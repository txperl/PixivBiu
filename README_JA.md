[English](README.md) · [简体中文](README_ZH.md) · **日本語**

# PixivBiu

[![Go](https://img.shields.io/github/go-mod/go-version/txperl/PixivBiu)](go.mod)
[![CI](https://img.shields.io/github/actions/workflow/status/txperl/PixivBiu/ci.yml?branch=master&label=CI)](https://github.com/txperl/PixivBiu/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/txperl/PixivBiu?sort=semver&label=Release)](https://github.com/txperl/PixivBiu/releases/latest)
[![License](https://img.shields.io/github/license/txperl/PixivBiu)](LICENSE)

PixivBiu、Pixiv をもっと快適に。

オープンソースの Pixiv ブラウザ＆ダウンローダー。デスクトップでもサーバーでも使えます。

[![Pixiv をもっと快適に](https://raw.githubusercontent.com/txperl/PixivBiu-Official/main/src/assets/og/ja.jpg)](https://biu.tls.moe/ja/)

## 機能

- 閲覧：本格的なクライアント体験、作品・ユーザー・ランキング、ブックマークやフォローなど
- 絞り込み：ブックマーク数・閲覧数・タグ・種類などで素早く絞り込み
- ダウンロード：オリジナル画質の一括ダウンロード、単一・複数ページ・うごイラなどに対応
- 定期実行：フォロー中の新着・ブックマーク・ランキング・特定の作者の作品を定期的に自動ダウンロード
- デスクトップ & サーバー：全プラットフォーム対応、Windows・macOS・Linux 向けのデスクトップ版とサーバー版パッケージ

## 使い方

### Core

フロントエンドとバックエンドの全機能を備え、軽量な構成や柔軟な管理、サーバーでの利用に向いています。

1. [Releases](https://github.com/txperl/PixivBiu/releases/latest#user-content-download) からお使いのシステム向けのパッケージをダウンロード
2. 展開して `pixivbiu` を実行
3. [http://127.0.0.1:4001](http://127.0.0.1:4001) を開く

### Desktop

Core をラップしたもので、機能は Core とまったく同じです。デスクトップ環境での利用に向いています。

1. [Releases](https://github.com/txperl/PixivBiu/releases/latest#user-content-download) からお使いのシステム向けのパッケージをダウンロード
2. 開いて実行

### Docker

```sh
docker run -d --name pixivbiu --restart unless-stopped \
  -p 127.0.0.1:4001:4001 \
  -v pixivbiu-data:/data \
  -v "$PWD/downloads:/downloads" \
  ghcr.io/txperl/pixivbiu:latest
```

または Docker Compose で：

```sh
git clone https://github.com/txperl/PixivBiu.git
cd PixivBiu

# コンテナのユーザーがダウンロード先に書き込めるようにする
mkdir -p downloads && sudo chown 65532:65532 downloads

docker compose up -d
```

プロキシ・更新・バックアップは [docs/DOCKER.md](docs/DOCKER.md) を参照してください。

## 設定

ほとんどの設定は設定ページで変更できます。一部のサーバー設定は、設定ファイルまたは環境変数からのみ変更できます：

| 変数                              | 用途                                                       |
| --------------------------------- | ---------------------------------------------------------- |
| `PIXIVBIU_SERVER_HOST`            | 待ち受けアドレス（既定 `127.0.0.1`、`0.0.0.0` で外部公開） |
| `PIXIVBIU_SERVER_PORT`            | 待ち受けポート（既定 `4001`）                              |
| `PIXIVBIU_LOG_LEVEL`              | ログレベル `debug` / `info` / `warn` / `error`             |
| `PIXIVBIU_DOWNLOAD_UGOIRA_FORMAT` | うごイラ出力 `webp` / `gif` / `none`                       |
| `PIXIVBIU_APP_LANGUAGE`           | UI 言語 `auto` / `en` / `zh-CN` / `zh-TW` / `ja`           |
| `PIXIVBIU_PIXIV_PROXY`            | プロキシ URL（`scheme://host`、空 = 直結）                 |

すべての設定は [docs/CONFIGURATION.md](docs/CONFIGURATION.md) を参照してください。

## 開発

Go 1.26+、Bun、Make が必要です。

```sh
git clone https://github.com/txperl/PixivBiu.git
cd PixivBiu

make dist        # フロントエンドをビルドして bin/pixivbiu に内蔵
./bin/pixivbiu
```

ローカル開発では、`make dev` でバックエンドを、`cd frontend && bun run dev` でフロントエンドを起動します。詳しくは [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) を参照してください。

## Disclaimer & License

This project is intended for personal study and research only. Please comply with Pixiv's Terms of Service, respect creators' copyright, and refrain from any commercial or infringing use, or from redistributing downloaded works.

Released under the [MIT](LICENSE) License.
