# 簿屿 BookIsle

> 私有自托管、多端可用（Desktop Web + Mobile PWA）、面向个人 / 家庭 / 多人协作的**零误差记账与 AA 分账系统**。  
> 数据 100% 存储在你自己的 SQLite 数据库中，无云端绑定、无广告、无任何遥测。

---

## 项目名称查重结论（`bookisle` / 簿屿）

在项目初始化前，我们针对 **`bookisle`** 及中文名 **`簿屿`** 完成了主流平台查重校验：

| 检查渠道 | 检索结果 | 结论 |
| --- | --- | --- |
| **npm Registry** | `bookisle` 与 `@bookisle/*` 均返回 `404`（0 个已发布包） | 无冲突 |
| **Docker Hub** | `bookisle` 关键词返回 `0` 个公开镜像仓库 | 无冲突 |
| **GitHub** | 记账 / 财务 / AA 分账领域 `0` 冲突（仅检出 2 个 `0-star` 的无关/阅读类个人仓库） | 无冲突 |
| **公网 / 应用商店** | 英文名仅见完全不同品类的电子书阅读/书单工具（如 iOS 书屿阅读器、book-isle.com）；中文名「簿屿」在记账与开源软件领域无冲突 | 安全可用 |

> **说明**：本项目「簿屿 BookIsle」专注个人与多人记账及精确 AA 分账，与上述电子书阅读类应用无任何关联。

---

## 核心特性

### 1. 完整基础记账体验
- **五类交易模型**：支持 `支出`、`收入`、`转账`、`退款`（支持关联原账单与按比例退回）、`报销`（含待报销 / 已报销状态追踪）。
- **灵活整理与检索**：自定义账户、收支分类、多标签、凭证附件（图片/PDF，单文件限制 5MB 并做安全 MIME 白名单校验）、关键词与多条件组合筛选。
- **效率工具**：
  - **批量编辑**：多选流水一键批量改分类、增删标签、改日期、改报销状态或批量删除。
  - **日历账单**：按月展示每日收支汇总，点击日期直达当日明细并快速补记。
  - **周期账单 & 快捷模板**：自动按日/周/月/年幂等生成固定账单，高频消费一键套用。
  - **数据导出**：支持导出标准多工作表 Excel（`.xlsx`，可选时间范围、账单类型、成员、分类及工作表范围）、CSV 与 JSON，自由迁移不锁定。
  - **票据小票打印**：支持为单笔账单生成拟物化纸质小票，展示完整 AA 分摊明细、条形码与印章，并一键保存高清 PNG 图片或打印。

### 2. 多账本隔离与实时协作
- **多账本严格隔离**：支持个人、家庭、情侣、旅行、团队与自定义账本；所有查询与写入均在数据库层强制绑定 `ledger_id` 边界，杜绝跨账本越权访问。
- **细粒度角色权限（RBAC）**：内置 `owner`（所有者）、`admin`（管理员）、`editor`（编辑者）、`viewer`（只读成员）四级权限。
- **虚拟/离线成员支持**：旅行或聚餐中可直接以昵称添加未注册同伴参与 AA 分账，后续同伴通过邀请码加入时可直接绑定承接历史账目。
- **实时多端同步（SSE）**：通过 Server-Sent Events 推送账单、分摊、结算与成员变更，协作成员页面自动刷新。
- **操作审计日志**：完整记录谁在何时修改了哪条账单或结算记录，多人协作透明可查。
- **默认简体中文与多主题**：默认简体中文（`zh-CN`），内置英文（`en-US`）下拉切换，并支持浅色 / 深色 / 跟随系统三种外观模式。
- **可控注册与初始管理员**：支持通过环境变量关闭公开注册（`ALLOW_REGISTRATION=false`）并在首次启动时幂等初始化管理员账号，适配纯私有自托管场景。

### 3. 零误差 AA 分账引擎原理（`@bookisle/core`）
传统 AA 记账工具常因使用 IEEE-754 浮点数或四舍五入截断而导致「总账对不上、凭空少几分钱、多人垫付越算越乱」。**簿屿 BookIsle** 在共享核心库 `@bookisle/core` 中从底层根治了这一痛点：

1. **全链路整数「分」运算（Integer Cents）**：系统内所有金额均以安全整数「分」（`100 = ¥1.00`）存储与计算，**严禁在分摊、余额与债务化简中使用浮点数**；份额比例采用 `BigInt` 精确有理数运算。
2. **多付款人 & 双向分摊**：同时支持**多人共同付款的支出分摊**，以及**多人共同收款的收入/退款分摊**，涵盖四大模式：`平均分摊 (equal)`、`按比例万分比 (percentage)`、`按份额 (shares)`、`指定金额 (exact)`。
3. **透明最大余数法（Largest Remainder Method）**：
   - 当遇到无法整除的金额（如 `¥100.00 ÷ 3`）时，引擎按余数从大到小、同余数按确定性 `memberId` 字典序分配每一分余数（`¥33.34 / ¥33.33 / ¥33.33`）。
   - 同时返回精确的 `remainderCents` 与 `remainderRecipients`，前端直接向成员公示「这 ¥0.01 分给了谁」，公开透明、零黑箱。
4. **运行时守恒断言**：每笔分账与全局账本余额强制校验：
   - $\sum \text{payers} = \text{totalCents}$
   - $\sum \text{shares} = \text{totalCents}$
   - $\sum \text{memberDeltas} = 0$（零和守恒，误差恒为 `¥0.00`）
5. **最优债务化简（Debt Simplification）**：
   - 对非零余额成员（≤14 人）使用**精确零和子集划分算法**求最小转账次数，更大规模群组自动切换最大债权/债务贪心匹配，并在输出前断言所有转账执行后全员余额归零。
   - 同时保留**原始两两欠款视图**、**部分结算 / 一键结清**以及逐笔累加核对的**余额明细（账目溯源）**。

---

## 快速开始

### 方式一：Docker Compose 独立自托管部署（推荐）

无需预装 Node.js 或任何外部数据库，单容器即可完成前后端运行与 SQLite 持久化。容器默认使用独立网络 `bookisle-net`、独立数据卷 `bookisle-data` 与独立端口 `3480`，与宿主机其他服务完全隔离。

```bash
# 1. （可选）复制环境变量示例并按需调整端口或密钥；跳过此步也可零配置直接启动
cp .env.example .env

# 2. 构建镜像并在后台启动服务
docker compose up -d --build

# 3. 查看健康状态与日志
docker compose ps
docker compose logs -f bookisle
```

启动完成后，在浏览器访问：`http://localhost:3480`（若在 `.env` 中修改了 `BOOKISLE_PORT`，请使用对应端口）。

> **安全与权限说明**：
> - 镜像以非 root 用户 `node`（UID `1000`）运行，并启用 `no-new-privileges`。
> - Docker Compose 默认关闭公开注册（`ALLOW_REGISTRATION=false`），并自动初始化管理员账号（默认 `admin` / `bookisle123`）。**对外暴露服务前，请务必在 `.env` 中修改 `ADMIN_PASSWORD` 为强密码！** 如需允许新成员自行注册，将 `ALLOW_REGISTRATION` 改为 `true` 即可。
> - 初始管理员创建为幂等操作：账号已存在后重启容器不会覆盖密码，也不会重复创建账本。
> - 若未配置 `SESSION_SECRET`，首次启动时会自动在 `/data/.secret` 生成并持久化随机密钥。
> - 如需将命名卷替换为宿主机目录绑定挂载（如 `./data:/data`），请确保宿主机目录归属 UID `1000`（Linux：`chown -R 1000:1000 ./data`）。

### 方式二：本地 Node.js 24 开发启动

要求环境：**Node.js >= 24.0.0**（原生内置 `node:sqlite`，零 C++ 原生编译依赖）。

```bash
# 1. 安装工作区依赖
npm install

# 2. 先构建共享核心库 @bookisle/core
npm run build --workspace=@bookisle/core

# 3. 启动前后端开发服务器（后端默认 :3480，前端 Vite 默认 :5173 并代理 /api）
npm run dev
```

也可分别启动或运行完整构建与测试：

```bash
# 全量构建 core / server / web
npm run build

# 运行核心数学引擎与后端集成测试
npm test

# 生产模式本地启动（前端静态产物由服务端统一托管于 :3480）
npm start
```

### 常用环境变量

参考 [`.env.example`](.env.example)：

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `BOOKISLE_PORT` | `3480` | Docker Compose 宿主机对外映射端口 |
| `SESSION_SECRET` | 空（自动生成） | 会话签名密钥；留空时自动生成并持久化到 `${DATA_DIR}/.secret` |
| `TZ` | `Asia/Shanghai` | 容器与账单默认时区 |
| `COOKIE_SECURE` | `false` | 启用 HTTPS 反向代理部署时设为 `true`，为会话 Cookie 加上 `Secure` 标志 |
| `ALLOW_REGISTRATION` | Docker `false` / 本地 `true` | 是否允许公开注册新账号；设为 `false` 时隐藏注册入口并拒绝 `/api/auth/register` |
| `ADMIN_USERNAME` | Docker `admin` / 本地为空 | 首次启动自动初始化的管理员用户名（与 `ADMIN_PASSWORD` 同时设置时生效，幂等执行） |
| `ADMIN_PASSWORD` | Docker `bookisle123` / 本地为空 | 初始管理员密码；**公网或局域网暴露前务必修改为强密码** |
| `ADMIN_DISPLAY_NAME` | `管理员` | 初始管理员显示昵称 |
| `PORT` | `3480` | 服务进程监听端口（容器内固定 `3480`） |
| `DATA_DIR` | `./data`（容器内 `/data`） | SQLite 数据库、`.secret` 与附件 `uploads/` 存储目录 |
| `WEB_DIST_DIR` | `./packages/web/dist` | 前端构建产物目录，存在时由服务端直接托管 SPA |

---

## 移动端 PWA 安装指南

簿屿 BookIsle 内置标准 `manifest.webmanifest` 与 Service Worker，可通过浏览器直接安装到手机桌面，获得接近原生 App 的独立窗口与快捷记账体验：

- **iOS（Safari）**：
  1. 使用 Safari 打开你的簿屿地址（建议通过局域网 HTTPS 或反向代理如 Caddy / Nginx 启用 HTTPS）。
  2. 点击底部「分享」按钮 -> 选择「添加到主屏幕」-> 确认名称「簿屿 BookIsle」。
- **Android（Chrome / Edge）**：
  1. 打开你的簿屿地址，点击地址栏右侧的「安装应用」图标，或右上角菜单 ->「添加到主屏幕 / 安装应用」。
- **桌面端（Chrome / Edge）**：
  1. 访问后点击地址栏右侧安装图标，即可作为独立桌面窗口运行。

---

## 数据备份与恢复指南

所有业务数据（SQLite 数据库、上传凭证附件 `uploads/`、自动生成的会话密钥 `.secret`）均集中存放在 `/data` 目录（Docker 默认命名卷 `bookisle-data`）。

### 1. Docker 命名卷备份与恢复

**完整归档备份**（建议先暂停容器以确保 WAL 文件完全落盘，耗时仅数秒）：

```bash
# 创建本地备份目录
mkdir -p ./backups

# 暂停服务 -> 打包数据卷 -> 恢复服务
docker compose stop bookisle
docker run --rm \
  -v bookisle-data:/data:ro \
  -v "$(pwd)/backups:/backup" \
  alpine tar czf "/backup/bookisle-$(date +%Y%m%d-%H%M%S).tar.gz" -C /data .
docker compose start bookisle
```

**从备份归档恢复**：

```bash
docker compose stop bookisle
docker run --rm \
  -v bookisle-data:/data \
  -v "$(pwd)/backups:/backup:ro" \
  alpine sh -c "rm -rf /data/* /data/.secret && tar xzf /backup/你的备份文件名.tar.gz -C /data && chown -R 1000:1000 /data"
docker compose start bookisle
```

### 2. 本地部署在线热备份（无需停机）

本地直接运行 Node 24 时，可使用内置的 SQLite `VACUUM INTO` 热备份脚本，在服务运行期间生成完整一致的数据库快照并同步附件目录：

```bash
node scripts/backup.mjs --data-dir ./data --out ./backups
```

### 3. Docker 独立构建与冒烟测试脚本

修改代码后，可使用脚本一键完成隔离镜像构建、临时端口（`13480`）健康检查与自动资源清理：

```bash
node scripts/smoke-docker.mjs
```

---

## 架构总览

本项目采用 TypeScript Monorepo（npm workspaces）架构，前后端共享同一套数学引擎与类型契约：

```text
BookIsle/
├── packages/
│   ├── core/          # @bookisle/core：整数分运算、共享领域类型、AA 分账引擎、余额溯源与最优债务化简
│   ├── server/        # @bookisle/server：Node 24 + Fastify + 原生 node:sqlite (WAL)、scrypt 鉴权、RBAC、SSE、SPA 托管
│   └── web/           # @bookisle/web：React 19 + Vite + Tailwind CSS + Radix + Zustand + PWA，桌面分栏与移动自适应界面
├── scripts/
│   ├── backup.mjs     # SQLite WAL 一致性在线热备份工具
│   └── smoke-docker.mjs # 独立隔离 Docker 构建与健康检查冒烟脚本
├── Dockerfile         # 多阶段 node:24-slim 精简生产镜像（非 root 运行 + HEALTHCHECK）
├── docker-compose.yml # 单容器独立网络 / 数据卷 / 端口隔离编排
└── .env.example       # 自托管环境变量模板
```

### 技术亮点
- **零原生编译负担**：基于 Node.js 24 内置 `node:sqlite`（`DatabaseSync` + `WAL` + 外键约束），在 Windows、macOS、Linux 及 ARM/x86 Docker 镜像中均无需 `node-gyp` 或 C++ 工具链。
- **前后端同源算账**：`@bookisle/web` 的分账实时预览与 `@bookisle/server` 的落库事务调用完全相同的 `@bookisle/core` 计算函数，保证「所见即所存」。
- **100% 隐私与自托管**：密码使用 Node 内置 `crypto.scryptSync` + 随机盐存储；会话支持 HttpOnly Cookie 与 Bearer Token；无任何第三方统计或外部云 API 依赖。

---

## 开源许可

本项目采用 [MIT License](https://opensource.org/licenses/MIT) 许可协议开源，可自由自托管、二次开发与私有部署。
