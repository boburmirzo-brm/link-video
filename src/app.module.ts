import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BotService } from './bot.service.js';
import { DownloaderService } from './downloader.service.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  providers: [BotService, DownloaderService],
})
export class AppModule {}
