# ソーダを1つのコンテナで動かす。Bot と Web ダッシュボードは同じプロセスで動く
# データ（SQLite）は /app/data に置くので、ボリュームにしておく（compose.yaml）

# 1段目: 画面のビルド。Vite などの開発用の依存はここだけで使う
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run web:build

# 2段目: 本番。本番用の依存と、ビルドした画面だけを持つ
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
# コマンドの登録と招待の URL を、コンテナの中からも実行できるようにする
COPY scripts/register-commands.ts scripts/invite.ts ./scripts/
COPY --from=build /app/dist/web ./dist/web
RUN mkdir -p data && chown -R node:node data
VOLUME ["/app/data"]
EXPOSE 3000
# クラウドのボリュームは root の持ち物としてつながれ、そのままでは書き込めない。持ち主を直してから、権限の弱い node で動かす
ENTRYPOINT ["sh", "-c", "chown node:node data && exec setpriv --reuid=node --regid=node --init-groups \"$@\"", "--"]
# Node 24 は TypeScript の型を外して直接動かせるので、tsx を本番に入れずに済む
CMD ["node", "src/index.ts"]
