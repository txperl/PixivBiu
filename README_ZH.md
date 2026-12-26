[English](README.md) · **简体中文** · [日本語](README_JA.md)

# PixivBiu

[![Go](https://img.shields.io/github/go-mod/go-version/txperl/PixivBiu)](go.mod)
[![CI](https://img.shields.io/github/actions/workflow/status/txperl/PixivBiu/ci.yml?branch=master&label=CI)](https://github.com/txperl/PixivBiu/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/txperl/PixivBiu?sort=semver&label=Release)](https://github.com/txperl/PixivBiu/releases/latest)
[![License](https://img.shields.io/github/license/txperl/PixivBiu)](LICENSE)

PixivBiu，更舒服地逛 Pixiv。

一款开源的 Pixiv 浏览与下载工具，桌面与服务器皆可使用。

[![更舒服地逛 Pixiv](https://raw.githubusercontent.com/txperl/PixivBiu-Official/main/src/assets/og/zh-cn.jpg)](https://biu.tls.moe/zh-cn/)

## 功能

- 浏览：完整客户端体验，作品、用户、排行，收藏与关注等
- 筛选：快速筛选，如收藏数、浏览量、标签、类型等
- 下载：原图批量下载，包括单图、多图、动图等
- 定时：支持定时任务，自动下载新作、收藏、排行榜和作者等来源的作品
- 桌面与服务器：全平台支持，提供 Windows、macOS、Linux 桌面与服务器包

## 使用

### Core

拥有完整前后端功能，适合轻量、可控、服务器的使用需求。

1. 在 [Releases](https://github.com/txperl/PixivBiu/releases/latest#user-content-download) 下载对应的程序包
2. 解压并运行 `pixivbiu`
3. 打开 [http://127.0.0.1:4001](http://127.0.0.1:4001)

### Desktop

对 Core 使用的封装，功能上与 Core 完全相同，适合桌面系统使用。

1. 在 [Releases](https://github.com/txperl/PixivBiu/releases/latest#user-content-download) 下载对应的程序包
2. 打开并运行即可

### Docker

```sh
docker run -d --name pixivbiu --restart unless-stopped \
  -p 127.0.0.1:4001:4001 \
  -v pixivbiu-data:/data \
  -v "$PWD/downloads:/downloads" \
  ghcr.io/txperl/pixivbiu:latest
```

或使用 Docker Compose：

```sh
git clone https://github.com/txperl/PixivBiu.git
cd PixivBiu

# 让容器用户可以写入下载目录
mkdir -p downloads && sudo chown 65532:65532 downloads

docker compose up -d
```

代理、更新与备份，参见 [docs/DOCKER.md](docs/DOCKER.md)。

## 配置

大部分设置可在设置页面中修改。少数服务器相关的配置，只能通过配置文件或环境变量修改：

| 变量                              | 作用                                              |
| --------------------------------- | ------------------------------------------------- |
| `PIXIVBIU_SERVER_HOST`            | 监听地址（默认 `127.0.0.1`；`0.0.0.0` 对外）      |
| `PIXIVBIU_SERVER_PORT`            | 监听端口（默认 `4001`）                           |
| `PIXIVBIU_LOG_LEVEL`              | 日志级别 `debug` / `info` / `warn` / `error`      |
| `PIXIVBIU_DOWNLOAD_UGOIRA_FORMAT` | 动图输出 `webp` / `gif` / `none`                  |
| `PIXIVBIU_APP_LANGUAGE`           | 界面语言 `auto` / `en` / `zh-CN` / `zh-TW` / `ja` |
| `PIXIVBIU_PIXIV_PROXY`            | 代理 URL（`scheme://host`，空 = 直连）            |

全部配置项参见 [docs/CONFIGURATION.md](docs/CONFIGURATION.md)。

## 开发

需要 Go 1.26+、Bun 与 Make。

```sh
git clone https://github.com/txperl/PixivBiu.git
cd PixivBiu

make dist        # 构建前端并内嵌进 bin/pixivbiu
./bin/pixivbiu
```

本地开发时，`make dev` 启动后端，`cd frontend && bun run dev` 启动前端。完整说明参见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## Disclaimer & License

This project is intended for personal study and research only. Please comply with Pixiv's Terms of Service, respect creators' copyright, and refrain from any commercial or infringing use, or from redistributing downloaded works.

Released under the [MIT](LICENSE) License.
