# 服务端技术栈说明

> 本文档只定技术选型与落地边界，**暂不添加源码**。  
> 客户端本地数据结构见：`assets/scripts/README_DATA.md`。

---

## 一、目标

用 **Node.js + TypeScript** 提供游戏后端能力，覆盖：

- 账号登录 / 自动登录（token）
- 玩家档案同步（金币、关卡、星级、图鉴、提示、商城）
- 关卡断点续玩（可选分阶段）
- 实名结论缓存、防沉迷时长（服务端权威）
- 隐私同意上报（审计）

先跑通本地/内网，再视量扩展。

---

## 二、推荐技术栈（总表）

| 层级 | 选型 | 说明 |
|---|---|---|
| 运行时 | **Node.js 20 LTS** | 与 TS 生态匹配，长期支持 |
| 语言 | **TypeScript** | 与客户端字段、接口契约一致 |
| HTTP 框架 | **Fastify 4/5** | 比 Express 更快，插件成熟，适合 JSON API |
| 校验 | **Zod** | 请求/响应 schema，和 TS 类型可互通 |
| ORM | **Drizzle ORM** | 轻量、SQL 清晰；支持 PostgreSQL / SQLite |
| 数据库（正式推荐） | **PostgreSQL（Neon 免费云）** | 标准关系库；免自建，控制台复制连接串即可 |
| 数据库（本机可选） | **SQLite 文件** | 离线开发零安装；表结构尽量与 Postgres 对齐 |
| 驱动 | **`postgres.js`（Postgres）** | 连 Neon/自建 Postgres；本地若用 SQLite 再用 better-sqlite3 |
| 认证 | **JWT**（access + refresh） | 对齐客户端已有 `SessionSave` |
| 密码/验证码 | 手机号验证码登录（先 mock，后接短信） | 游客账号单独签发 |
| 日志 | **pino**（Fastify 默认） | JSON 日志，便于以后接采集 |
| 进程管理（部署） | **pm2** 或直接 `node dist` | 本地开发用 `tsx` 热更即可 |
| 包管理 | **pnpm**（或 npm） | 锁版本，CI 稳定 |

**不选 NestJS 的原因（初期）：** 样板多；当前接口量不大，Fastify 更轻。

**不选 MongoDB 的原因：** 与现有账号/星级/商城表结构不匹配。

---

## 三、数据库：PostgreSQL 如何？

### 结论（先看这个）

**PostgreSQL 很适合本项目，正式环境建议就用它。**  
不想自己装的话，用 **Neon**（云 PostgreSQL，有免费档）：注册 → 建项目 → 复制 `DATABASE_URL` → 服务端连上即可。

本机完全不想联网/装库时，可以用 SQLite 文件顶开发；**表结构按 Postgres 设计**，避免以后大迁。

### PostgreSQL 对本项目的好处

| 点 | 说明 |
|---|---|
| 并发与扣款 | 金币兑换、多端同时写，事务/行锁比 SQLite 从容 |
| 数据模型 | `users`、星级、商城持有、图鉴等关系清晰，外键好做 |
| 运营查询 | 以后排行、对账、导表都方便 |
| JSON | 断点续玩、`hint_levels` 等可用 `jsonb` |
| 生态 | Node/TS、Drizzle、各类托管都是主流 |

### 代价（怎么规避）

| 代价 | 规避 |
|---|---|
| 自己装 Postgres 麻烦 | **不要自建**，用 Neon / Supabase 托管 |
| 免费档空闲会休眠（Neon） | 下一次请求多几百毫秒唤醒；休闲解谜可接受 |
| 本机离线 | 开发机可用 SQLite，或继续连 Neon |

### PostgreSQL vs SQLite vs 云 SQLite

| | PostgreSQL（Neon） | 本地 SQLite | Turso（云 SQLite） |
|---|---|---|---|
| 安装 | 免（云） | 免 | 免（云） |
| 并发/事务 | 强 | 弱于 PG | 中 |
| 正式推荐 | **是** | 仅开发备选 | 想死磕 SQLite 时 |
| 运营后台 | 方便 | 一般 | 一般 |
| 和 Drizzle | 原生支持 | 支持 | 支持（libSQL） |

**默认选型：正式 = PostgreSQL @ Neon；开发也可直接连 Neon，少维护两套库。**

### 第三方托管对照

| 服务 | 类型 | 说明 | 建议 |
|---|---|---|---|
| **Neon** | 云 PostgreSQL | 免费档约 1GB/项目；空闲休眠 | **首选** |
| **Supabase** | 云 PostgreSQL + 附带能力 | 可当纯库；免费项目闲置约 1 周可能暂停 | 备选 |
| **Turso** | 云 SQLite | 坚持 SQLite 云托管 | 备选 |
| MongoDB Atlas | 文档库 | 要改模型 | 不推荐 |

额度、是否绑卡、是否暂停以各官网为准。

### 云数据库 ≠ 云服务器

| | 云数据库（Neon） | 云服务器（跑 Node） |
|---|---|---|
| 干什么 | 存玩家数据、表 | 跑 Fastify 接口 |
| 现在的选型 | PostgreSQL | 还没定，见下 |

数据库在 Neon，接口程序仍要有一台机器跑。**本机不适合你：电脑关机后玩家就进不去。** 需要一台不依赖你电脑的云主机。

**能长期白嫖、适合这个 Node 项目的：**

| 平台 | 免费内容（以官网为准） | 注意 |
|---|---|---|
| **自己电脑** | 完全免费 | 开发、联调首选；关机就没了 |
| **Render** | 免费 Web 服务，约 750 小时/月，可跑 Node | **闲置约 15 分钟休眠**，唤醒大约 1 分钟；不适合正式服 |
| **Koyeb** | 每组织 1 个免费实例（约 512MB） | **约 1 小时无流量会缩到 0**；机房在欧美 |
| **Oracle Cloud Always Free** | 长期免费的小虚拟机（ARM） | 真正一直开着；注册和系统配置更麻烦 |
| **Google Cloud Run** | 按请求计费，每月有免费额度 | 适合短请求；要打成容器，配置比 Render 多 |

国内玩家访问海外免费机往往较慢，也可能不稳。正式上线再考虑国内云（阿里云 / 腾讯云），新用户常有代金券，**一般不是永久免费**。

**按「电脑关机后还能访问」来选：**

| 你的要求 | 用哪个 |
|---|---|
| 免费，电脑关了别人也能连上，接受第一次打开要等大约 1 分钟 | **Render 免费 Web 服务**（最省事，不用自己装系统） |
| 免费，而且希望一直开着、不要休眠 | **Oracle Cloud Always Free** 小虚拟机（要自己装 Node，注册更麻烦） |

Koyeb 也可以，同样会在没人访问时停掉。Cloud Run 按次唤醒，配置更重。

国内玩家走海外免费机可能偏慢。等要正式上线、不能接受冷启动时，再换国内按月的云服务器。数据仍然放 Neon，和机器分开。

### 可视化看表 / 建表 / 改表

| 工具 | 怎么用 | 适合做什么 |
|---|---|---|
| **Neon 控制台** | 浏览器打开项目 → Tables / SQL Editor | 不装软件就能看表、跑 SQL。建表改表主要靠写 SQL |
| **Drizzle Studio** | 工程里执行 `pnpm drizzle-kit studio`，浏览器打开 | 和本项目 ORM 配套；**看数据、改行**很方便。表结构建议仍用迁移文件 |
| **DBeaver**（免费） | 用 `DATABASE_URL` 连 Neon | **可视化建表、改字段、看数据**都有，功能最全 |
| **Beekeeper Studio** | 同样填连接串 | 界面更干净，建表改表、看数据都够用 |

**建议用法：**

- 日常看数据、改几行测试数据 → **Drizzle Studio** 或 **Neon 控制台**
- 想鼠标点着建表、加字段 → **DBeaver**
- 正式表结构仍以代码迁移为准（`drizzle/`），避免只在界面上改、仓库里没有记录

连接信息都用 Neon 给的 `DATABASE_URL`（主机、库名、用户、密码、SSL 打开）。

### 连接方式（有源码后）

```bash
# Neon 控制台复制，例如：
DATABASE_URL=postgresql://USER:PASS@HOST/DB?sslmode=require
```

本地若仍用文件库（可选）：

```bash
DATABASE_URL=file:./data/mazi.db
```

---

## 四、架构示意

```
Cocos 客户端
    │  HTTPS / HTTP JSON
    ▼
Fastify (TS)
    ├── auth / player / progress / compliance / shop
    │
    ▼
Drizzle ORM
    │
    ├── 正式：PostgreSQL（Neon）  ← 推荐
    └── 可选：本地 SQLite 文件
```

原则：

1. **服务端权威**：金币、持有物、星级发奖、实名结论，以库为准。
2. **登录发 token**：access 短时、refresh 长时。
3. **按 uid 分桶**：避免本机多账号串数据。

---

## 五、与客户端数据的对应关系

| 客户端（现） | 服务端表（建议） | 同步时机 |
|---|---|---|
| `AccountSave` | `users` | 登录、改头像、注销状态 |
| `SessionSave` | `refresh_tokens`（便于吊销） | 登录 / 刷新 / 退出 |
| `level_record_v1` | `level_records` | 通关结算后 |
| `level_progress_v1` | `level_progress`（jsonb） | 退出关卡 / 切后台 |
| `shop_local` + gold | `users.gold` + `shop_owned` / `shop_daily` | 兑换、发奖 |
| `handbook_unlocked` | `handbook` 或 users JSON | 解锁时 |
| `hint_levels` | `hint_levels` 或 users JSON | 使用提示时 |
| `compliance_privacy` | `privacy_agrees` | 同意时上报 |
| `compliance_realname` | `realname_results` | 服务端写结论 |
| `compliance_anti` | `anti_daily` | 时长上报 |
| 测试实名预设 | **不入库** | 仅客户端 |

详见 `assets/scripts/README_DATA.md` 中 `ServerPlayerProfile`。

---

## 六、推荐目录（后续加源码时按此建）

```
server/
  README.md
  package.json
  tsconfig.json
  src/
    main.ts
    app.ts
    config.ts              # PORT / DATABASE_URL / JWT
    db/
      client.ts            # drizzle + postgres（或 sqlite）
      schema.ts
      migrate.ts
    modules/
      auth/ player/ progress/ shop/ compliance/
    common/
      jwt.ts
      errors.ts
  data/                    # 仅本地 sqlite 时使用，gitignore
```

```bash
cd server
pnpm i
pnpm dev
# http://127.0.0.1:3000 ，DATABASE_URL 指向 Neon 或本地文件
```

---

## 七、接口分层（第一期范围）

1. **认证**：手机号验证码、游客、refresh、退出  
2. **玩家档案**：拉取 / 回写  
3. **商城**：服务端扣金币兑换  
4. **合规（二期）**：隐私、实名、防沉迷时长  

关卡断点建议二期。

---

## 八、备选

| 需求 | 备选 |
|---|---|
| 坚持 SQLite 云托管 | Turso |
| 要 Auth/Storage 全家桶 | Supabase（库用 PG，Auth 可后接） |
| 团队更熟 Nest | NestJS + Drizzle/Prisma |
| 实时对战 | 本期不做 |

---

## 九、环境变量（约定）

| 变量 | 开发默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 服务端口 |
| `DATABASE_URL` | Neon 连接串，或 `file:./data/mazi.db` | **正式用 Postgres URL** |
| `JWT_ACCESS_SECRET` | 开发固定串 | 生产必改 |
| `JWT_REFRESH_SECRET` | 开发固定串 | 生产必改 |
| `CORS_ORIGIN` | `*` | 生产收紧 |

---

## 十、落地顺序

| 阶段 | 内容 | 源码 |
|---|---|---|
| **0（当前）** | 技术栈与数据文档 | 仅 README |
| **1** | Fastify + TS + **Postgres（Neon）** + 建表 | 待确认后添加 |
| **2** | 登录 / token / 拉档案 | 对接客户端 |
| **3** | 通关星级、金币、商城 | |
| **4** | 图鉴、提示、断点 | |
| **5** | 实名 + 防沉迷 | |

---

## 十一、从零搭建（按这个顺序做）

定案：

- **Node.js + TypeScript + Fastify** 跑接口
- **PostgreSQL 用 Neon**（云数据库）
- **Render** 只部署 Node（电脑关机也能访问；空闲会休眠）
- **DBeaver** 连 Neon，可视化看表、改表

不要用 Render 自带的免费 Postgres，那个库大约 30 天后会失效。

### 第 1 步：建云数据库（Neon）

1. 打开 [https://neon.tech](https://neon.tech) 注册（可用 GitHub 登录）。
2. 新建 Project，名字例如 `operation-mazi`。区域尽量选离玩家近的（有新加坡就选新加坡）。
3. 进入项目 → **Connect** / **Connection string**，复制 **pooled** 连接串，形如：  
   `postgresql://用户:密码@主机/库名?sslmode=require`
4. 把这串存到本机记事本，后面 DBeaver 和 Render 都要用。不要写进仓库，也不要提交到 Git。

### 第 2 步：用 DBeaver 连上并确认能看表

1. 安装 [DBeaver Community](https://dbeaver.io/download/)（免费版）。
2. 新建连接 → 选 **PostgreSQL**。
3. 在 URL 页签粘贴整段连接串；或拆开填 Host、Database、Username、Password。
4. **SSL** 打开（`sslmode=require`）。驱动缺失时按提示下载。
5. 测试连接成功后，左侧能看到库。此时还没有业务表，属正常。
6. 先建一张试表确认能改库（SQL 编辑器执行）：

```sql
create table if not exists healthcheck (
  id serial primary key,
  note text not null,
  created_at timestamptz not null default now()
);
insert into healthcheck (note) values ('dbeaver ok');
```

刷新后应能在表里看到一行 `dbeaver ok`。

### 第 3 步：准备代码仓库

1. 本仓库已有 `server/README.md`。业务代码还没写，下一步是在 `server/` 里初始化 Node 工程（Fastify + Drizzle + Postgres）。
2. 需要能把代码推到 **GitHub**（Render 从 GitHub 拉代码部署）。若还没有远程仓库，先建一个空仓库并推送当前项目。
3. 确认 `.gitignore` 忽略 `server/.env`、`server/data/`。

### 第 4 步：本地先跑通再部署

有 `server` 源码之后：

1. 在 `server/` 建 `.env`（不要提交）：

```bash
PORT=3000
DATABASE_URL=这里贴 Neon 连接串
JWT_ACCESS_SECRET=自己写一长串随机字符
JWT_REFRESH_SECRET=再写另一长串
CORS_ORIGIN=*
```

2. 安装依赖并启动（具体脚本以 `package.json` 为准）：

```bash
cd server
pnpm i
pnpm dev
```

3. 浏览器或接口工具访问本机健康检查（例如 `http://127.0.0.1:3000/health`）。
4. 回到 DBeaver 刷新，应能看到代码迁移创建的业务表。

### 第 5 步：部署到 Render（电脑关机后仍可访问）

1. 打开 [https://render.com](https://render.com) 注册，连接 GitHub。
2. **New → Web Service**，选中这个仓库。
3. 设置：
   - **Root Directory**：`server`
   - **Runtime**：Node
   - **Build Command**：`pnpm install && pnpm build`（若用 npm 则改成对应命令）
   - **Start Command**：`pnpm start` 或 `node dist/main.js`
   - **Instance Type**：**Free**
4. **Environment** 增加与本地 `.env` 相同的变量：`DATABASE_URL`、`JWT_ACCESS_SECRET`、`JWT_REFRESH_SECRET`、`CORS_ORIGIN`。`PORT` 用 Render 提供的即可，不必写死。
5. 部署完成后打开 Render 给的 `https://xxx.onrender.com/health`。
6. 免费实例大约 **15 分钟无人访问会休眠**，下次请求要等约 1 分钟。这不影响数据库里的数据（数据在 Neon）。

### 第 6 步：客户端以后怎么接

部署成功后，把游戏里的服务器地址配成 Render 的 URL。登录、拉档案等接口再按阶段接到现有 `AccountData`。这一步等服务端第一期接口写完再做。

---

## 十二、结论

- **语言**：Node.js + TypeScript。  
- **框架**：Fastify + Zod + Drizzle。  
- **数据库**：**PostgreSQL 可以、且建议作为正式库**；用 **Neon 免费云** 就不用自己装/运维。  
- **本机**：可选 SQLite，或开发也直连 Neon。  
- **认证**：JWT access + refresh。  

若你确认「就定 Neon + PostgreSQL」，下一步再在 `server/` 初始化工程（仍可先只做 auth + profile）。
