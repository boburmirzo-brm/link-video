import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Bot, Context, InputFile } from 'grammy';
import { DownloaderService, TooLargeError } from './downloader.service.js';

const MAX_PARALLEL = 2;
const CACHE_SIZE = 1000;

@Injectable()
export class BotService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(BotService.name);
  private readonly bot: Bot;
  private readonly deleteOriginal: boolean;

  private readonly queue: (() => Promise<void>)[] = [];
  private active = 0;

  /** url -> Telegram file_id: takroriy link qayta yuklanmaydi */
  private readonly cache = new Map<string, string>();

  constructor(
    config: ConfigService,
    private readonly downloader: DownloaderService,
  ) {
    this.bot = new Bot(config.getOrThrow<string>('BOT_TOKEN'), {
      client: { apiRoot: config.get<string>('TELEGRAM_API_ROOT') || 'https://api.telegram.org' },
    });
    this.deleteOriginal = config.get('DELETE_ORIGINAL') === 'true';
  }

  onApplicationBootstrap() {
    this.bot.command('start', (ctx) =>
      ctx.reply("Instagram yoki YouTube Shorts linkini tashlang, videoni o'zini yuboraman."),
    );

    this.bot.on('message:text', (ctx) => {
      const link = this.downloader.findLink(ctx.msg.text);
      if (!link) return;
      // Kutib turmaymiz, aks holda bot boshqa xabarlarni ko'rmay qoladi
      this.enqueue(() => this.handle(ctx, link.url, link.onlyLink));
    });

    this.bot.catch((e) => this.log.error(e.message));
    this.bot
      .start({ onStart: (me) => this.log.log(`@${me.username} ishga tushdi`) })
      .catch((e) => {
        this.log.error(`Bot to'xtadi: ${e.message}`);
        process.exit(1);
      });
  }

  async onApplicationShutdown() {
    await this.bot.stop();
  }

  private enqueue(job: () => Promise<void>) {
    this.queue.push(job);
    this.next();
  }

  private next() {
    if (this.active >= MAX_PARALLEL) return;
    const job = this.queue.shift();
    if (!job) return;
    this.active++;
    void job()
      .catch((e) => this.log.error(e))
      .finally(() => {
        this.active--;
        this.next();
      });
  }

  private async handle(ctx: Context, url: string, onlyLink: boolean) {
    const typing = () => void ctx.replyWithChatAction('upload_video').catch(() => {});
    typing();
    const timer = setInterval(typing, 4500);

    try {
      await this.sendVideo(ctx, url, onlyLink);
    } catch (e) {
      this.log.error(`${url}: ${(e as { stderr?: string }).stderr || (e as Error).message}`);
      const text =
        e instanceof TooLargeError
          ? 'Video 50 MB dan katta, Telegram botga yuborishga ruxsat bermaydi.'
          : "Videoni yuklab bo'lmadi. Video yopiq yoki o'chirilgan bo'lishi mumkin.";
      await ctx.reply(text, { reply_parameters: this.replyTo(ctx) });
      return;
    } finally {
      clearInterval(timer);
    }

    // Linkdan boshqa matn ham bo'lsa, odamning gapi yo'qolmasligi uchun o'chirmaymiz
    if (this.deleteOriginal && onlyLink) {
      await ctx
        .deleteMessage()
        .catch(() => this.log.warn("Xabarni o'chirib bo'lmadi: botni admin qiling"));
    }
  }

  private async sendVideo(ctx: Context, url: string, onlyLink: boolean) {
    const willDelete = this.deleteOriginal && onlyLink;
    const inGroup = ctx.chat?.type !== 'private';
    const name = [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(' ');
    const options = {
      // Asl xabar o'chsa, linkni kim tashlagani captionda qoladi
      caption: willDelete && inGroup && name ? `${name}:\n${url}` : url,
      supports_streaming: true,
      message_thread_id: ctx.msg?.is_topic_message ? ctx.msg.message_thread_id : undefined,
      reply_parameters: willDelete ? undefined : this.replyTo(ctx),
    };

    const cached = this.cache.get(url);
    if (cached) {
      await ctx.replyWithVideo(cached, options);
      return;
    }

    const video = await this.downloader.download(url);
    try {
      const sent = await ctx.replyWithVideo(new InputFile(video.path, 'video.mp4'), {
        ...options,
        width: video.width,
        height: video.height,
        duration: video.duration,
      });
      if (sent.video) {
        if (this.cache.size >= CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(url, sent.video.file_id);
      }
    } finally {
      await video.cleanup();
    }
  }

  private replyTo(ctx: Context) {
    return { message_id: ctx.msg!.message_id, allow_sending_without_reply: true };
  }
}
