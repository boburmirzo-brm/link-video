import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Telegram Bot API orqali yuborish chegarasi 50 MB
const MAX_BYTES = 49 * 1024 * 1024;

const INSTAGRAM =
  /(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/(?:[\w.]+\/)?(reels?|p|tv)\/([\w-]+)\/?(?:\?\S*)?/i;
const SHORTS =
  /(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/shorts\/([\w-]{11})(?![\w-])\/?(?:\?\S*)?/i;

// Mintaqaviy Instagram CDN serveri DNS'da topilmasa chiqadigan xato
const DEAD_CDN = /Failed to resolve '[\w.-]+\.fna\.fbcdn\.net'/;
// Faqat URL boshidagi server nomi: _nc_ht= parametri imzoga kiradi, unga tegmaymiz
const FNA_HOST = /https:\/\/[\w.-]+\.fna\.fbcdn\.net\//g;
const MAIN_CDN = 'scontent.cdninstagram.com';

export class TooLargeError extends Error {}

export interface Video {
  path: string;
  width?: number;
  height?: number;
  duration?: number;
  /** Vaqtinchalik fayllarni o'chiradi */
  cleanup: () => Promise<void>;
}

@Injectable()
export class DownloaderService {
  private readonly log = new Logger(DownloaderService.name);

  constructor(private readonly config: ConfigService) {}

  /** Matndan birinchi Instagram yoki Shorts linkni topadi, kuzatuv parametrlarisiz qaytaradi */
  findLink(text: string): { url: string; onlyLink: boolean } | null {
    const insta = INSTAGRAM.exec(text);
    const shorts = SHORTS.exec(text);
    if (insta && (!shorts || insta.index < shorts.index)) {
      const type = insta[1].toLowerCase() === 'reels' ? 'reel' : insta[1].toLowerCase();
      return {
        url: `https://www.instagram.com/${type}/${insta[2]}/`,
        onlyLink: text.trim() === insta[0],
      };
    }
    if (shorts) {
      return {
        url: `https://www.youtube.com/shorts/${shorts[1]}`,
        onlyLink: text.trim() === shorts[0],
      };
    }
    return null;
  }

  async download(url: string): Promise<Video> {
    const dir = await mkdtemp(join(tmpdir(), 'video-'));
    const cleanup = () => rm(dir, { recursive: true, force: true });
    try {
      // Avval 1080p, fayl katta chiqsa 480p
      for (const res of [1080, 480]) {
        const video = await this.fetch(url, dir, res);
        if ((await stat(video.path)).size <= MAX_BYTES) {
          return { ...video, cleanup };
        }
      }
      throw new TooLargeError();
    } catch (e) {
      await cleanup();
      throw e;
    }
  }

  private async fetch(url: string, dir: string, res: number) {
    const args = [
      '--no-warnings',
      '--no-progress',
      '--playlist-items', '1',
      // H.264 hamma telefonda ochiladi
      '-S', `vcodec:h264,res:${res},acodec:aac`,
      '--merge-output-format', 'mp4',
      '--socket-timeout', '20',
      // YouTube uchun JS muhiti kerak, shu Node ni ishlatamiz
      '--js-runtimes', `node:${process.execPath}`,
      '-o', join(dir, `${res}.%(ext)s`),
      '--print', 'after_move:%(.{filepath,width,height,duration})j',
    ];

    const cookies = this.config.get<string>('COOKIES_FILE');
    if (cookies) {
      // yt-dlp cookies faylni qayta yozadi, shuning uchun nusxasini beramiz
      const copy = join(dir, 'cookies.txt');
      await copyFile(cookies, copy);
      args.push('--cookies', copy);
    }

    const bin = this.config.get<string>('YTDLP_PATH') || 'yt-dlp';
    let stdout: string;
    try {
      ({ stdout } = await run(bin, [...args, '--', url], { timeout: 180_000 }));
    } catch (e) {
      const stderr = (e as { stderr?: string }).stderr ?? '';
      if (!DEAD_CDN.test(stderr)) throw e;
      stdout = await this.retryViaMainCdn(bin, args, url, dir);
    }
    const line = stdout.trim().split('\n')[0];
    if (!line) throw new Error('Postda video topilmadi');

    const info = JSON.parse(line);
    const int = (n: unknown) => (typeof n === 'number' ? Math.round(n) : undefined);
    return {
      path: info.filepath as string,
      width: int(info.width),
      height: int(info.height),
      duration: int(info.duration),
    };
  }

  /**
   * Instagram ba'zan DNS'da yo'q mintaqaviy CDN serverini beradi (masalan instagram.ftas2-2.fna.fbcdn.net).
   * Video ma'lumotini olib, server nomini asosiy CDN ga almashtiramiz va shu ma'lumotdan yuklaymiz.
   */
  private async retryViaMainCdn(bin: string, args: string[], url: string, dir: string) {
    this.log.warn(`${url}: CDN serveri topilmadi, ${MAIN_CDN} orqali qayta urinilmoqda`);
    // -J o'z JSON ini chiqaradi, --print aralashmasligi kerak
    const p = args.indexOf('--print');
    const infoArgs = [...args.slice(0, p), ...args.slice(p + 2)];
    const { stdout: json } = await run(bin, [...infoArgs, '-J', '--', url], {
      timeout: 180_000,
      maxBuffer: 64 * 1024 * 1024,
    });
    const infoFile = join(dir, 'info.json');
    await writeFile(infoFile, json.replace(FNA_HOST, `https://${MAIN_CDN}/`));
    const { stdout } = await run(bin, [...args, '--load-info-json', infoFile], { timeout: 180_000 });
    return stdout;
  }
}
