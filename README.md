**English** · [简体中文](README_ZH.md) · [日本語](README_JA.md)

# PixivBiu

[![Go](https://img.shields.io/github/go-mod/go-version/txperl/PixivBiu)](go.mod)
[![CI](https://img.shields.io/github/actions/workflow/status/txperl/PixivBiu/ci.yml?branch=master&label=CI)](https://github.com/txperl/PixivBiu/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/txperl/PixivBiu?sort=semver&label=Release)](https://github.com/txperl/PixivBiu/releases/latest)
[![License](https://img.shields.io/github/license/txperl/PixivBiu)](LICENSE)

PixivBiu, a nicer way to browse Pixiv.

An open-source Pixiv browser and downloader, for desktop or server.

[![A nicer way to browse Pixiv](https://raw.githubusercontent.com/txperl/PixivBiu-Official/main/src/assets/og/en.jpg)](https://biu.tls.moe/)

## Features

- Browse: a full client experience, with illusts, users, rankings, bookmarks, follows and more
- Filter: quickly narrow lists by bookmarks, views, tags, type and more
- Download: original-quality downloads in bulk, of single images, multi-page works, ugoira and more
- Schedule: automatic downloads on a schedule, from followed artists' new works, bookmarks, rankings or a single artist
- Desktop & server: all platforms, with desktop and server packages for Windows, macOS and Linux

## Usage

### Core

The full frontend and backend, for lightweight, self-managed or server use.

1. Download the package for your system from [Releases](https://github.com/txperl/PixivBiu/releases/latest#user-content-download)
2. Unzip and run `pixivbiu`
3. Open [http://127.0.0.1:4001](http://127.0.0.1:4001)

### Desktop

Wraps Core with exactly the same features, for desktop systems.

1. Download the package for your system from [Releases](https://github.com/txperl/PixivBiu/releases/latest#user-content-download)
2. Open and run it

### Docker

```sh
docker run -d --name pixivbiu --restart unless-stopped \
  -p 127.0.0.1:4001:4001 \
  -v pixivbiu-data:/data \
  -v "$PWD/downloads:/downloads" \
  ghcr.io/txperl/pixivbiu:latest
```

Or with Docker Compose:

```sh
git clone https://github.com/txperl/PixivBiu.git
cd PixivBiu

# make the downloads directory writable by the container's user
mkdir -p downloads && sudo chown 65532:65532 downloads

docker compose up -d
```

See [docs/DOCKER.md](docs/DOCKER.md) for proxies, updates and backups.

## Configuration

Most settings are on the Settings page. A few server settings are read only from the config file or environment variables:

| Variable                          | Purpose                                                   |
| --------------------------------- | --------------------------------------------------------- |
| `PIXIVBIU_SERVER_HOST`            | Listen address (default `127.0.0.1`; `0.0.0.0` to expose) |
| `PIXIVBIU_SERVER_PORT`            | Listen port (default `4001`)                              |
| `PIXIVBIU_LOG_LEVEL`              | Log level `debug` / `info` / `warn` / `error`             |
| `PIXIVBIU_DOWNLOAD_UGOIRA_FORMAT` | Ugoira output `webp` / `gif` / `none`                     |
| `PIXIVBIU_APP_LANGUAGE`           | UI language `auto` / `en` / `zh-CN` / `zh-TW` / `ja`      |
| `PIXIVBIU_PIXIV_PROXY`            | Proxy URL (`scheme://host`, empty = direct)               |

See [docs/CONFIGURATION.md](docs/CONFIGURATION.md) for every setting.

## Development

Requires Go 1.26+, Bun and Make.

```sh
git clone https://github.com/txperl/PixivBiu.git
cd PixivBiu

make dist        # build the frontend and embed it in bin/pixivbiu
./bin/pixivbiu
```

For local development, run `make dev` for the backend and `cd frontend && bun run dev` for the frontend. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for the full guide.

## Disclaimer & License

This project is intended for personal study and research only. Please comply with Pixiv's Terms of Service, respect creators' copyright, and refrain from any commercial or infringing use, or from redistributing downloaded works.

Released under the [MIT](LICENSE) License.
