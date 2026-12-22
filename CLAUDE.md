# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Telegram bot (NestJS + grammY) that watches group/private chats for Instagram (reel/p/tv) or YouTube Shorts links, downloads the video with `yt-dlp`, and replies with the video file, keeping the link in the caption. User-facing strings, code comments, and the README are in Uzbek; keep new ones in Uzbek too.

## Commands

- `npm run build`: compile TypeScript (`tsc`) from `src/` to `dist/`
- `npm start`: run `dist/main.js`
- `npm run dev`: build and run
- `docker compose up -d --build` / `docker compose logs -f`: run in Docker (the image installs ffmpeg and `yt-dlp[default,curl-cffi]`)
- `yt-dlp "LINK"`: check a failing link outside the bot first

There are no tests and no linter. Running outside Docker needs Node 22+, Python 3.10+ with `yt-dlp` installed, and ffmpeg on PATH.

## Architecture

- `main.ts` creates a NestJS **application context** (no HTTP server); the bot uses long polling. Shutdown hooks stop the bot.
- `BotService` owns the grammY `Bot`. The `message:text` handler does **not** await the download. It pushes jobs onto an in-memory queue with `MAX_PARALLEL = 2` concurrency so polling never blocks. It keeps an in-memory LRU-ish `url -> Telegram file_id` cache (1000 entries), so a repeated link is re-sent by `file_id` without downloading again. The cache is lost on restart.
- `DownloaderService.findLink` normalizes the first matching link (strips tracking params, `reels` -> `reel`) and reports `onlyLink` (message is just the link). `download` runs `yt-dlp` via `execFile` in a temp dir, trying 1080p then 480p (H.264/AAC, mp4) to stay under the Bot API's 50 MB limit (`MAX_BYTES` = 49 MB), and throws `TooLargeError` otherwise. Metadata comes from yt-dlp's `--print after_move:...j` JSON line. Callers must call `video.cleanup()`.
- yt-dlp is pointed at the running Node binary via `--js-runtimes` (needed for YouTube). The cookies file is **copied** into the temp dir before each run, because yt-dlp rewrites it and the Docker mount is read-only.
- Delete behavior: when `DELETE_ORIGINAL=true` **and** the message contained only the link, the original message is deleted after a successful send. In groups the caption is then prefixed with the sender's name. Messages with extra text are never deleted. Forum topics are respected via `message_thread_id`.

## Configuration (`.env`, loaded by `@nestjs/config`)

- `BOT_TOKEN` (required)
- `DELETE_ORIGINAL`: `true` to delete link-only messages (the bot must be a group admin, and privacy mode must be disabled in @BotFather)
- `COOKIES_FILE`: optional Netscape cookies file (e.g. `./secrets/cookies.txt`) for when Instagram or YouTube asks for login. `secrets/` is mounted read-only in Docker and git/docker-ignored.
- `YTDLP_PATH`: optional yt-dlp binary path
- `TELEGRAM_API_ROOT`: optional custom Bot API server (not in `.env.example`)

When downloads suddenly break, the usual fix is updating yt-dlp: `docker compose build --no-cache && docker compose up -d`.

## Notes

- ESM project (`"type": "module"`, `nodenext`): relative imports must use the `.js` extension. Top-level `await` is used in `main.ts`.
- Decorators rely on `experimentalDecorators` + `emitDecoratorMetadata` and `import 'reflect-metadata'` in `main.ts`.
