# 部署配置文档（面向 Agent）

本文档供其他 agent 照着完成「子网站管理平台」的部署与运维。所有路径、账号、端口均为已验证的实测值。

- 项目类型：Node.js + Express，无需构建（no build）
- 监听端口：**3000**（`server.js` 中 `PORT` 常量硬编码）
- 入口：`server.js`
- 依赖：`express`、`bcrypt`（原生模块）、`multer`、`cors`、`body-parser`；管理员库用 Node 内置 `node:sqlite`

---

## 1. 远程连接服务器

| 项 | 值 |
|---|---|
| 主机 | `10.75.18.164` |
| 端口 | `22` |
| 用户 | `Administrator` |
| 私钥 | `D:\服务器\learnsite_colleague_key`（明文，411 字节） |

**不要新建密钥。** 密钥由历史「去服务器」任务提供，路径固定。

Git Bash（Windows 本机）连接示例：

```bash
cd /d/服务器 && ssh -i ./learnsite_colleague_key \
  -o ConnectTimeout=15 -o BatchMode=yes \
  Administrator@10.75.18.164 "命令"
```

### 远端 shell 注意事项

远端默认 shell 是 **cmd.exe，不是 bash**：

- 路径用反斜杠 `D:\LabPlatform\website`
- 执行 PowerShell 必须显式写出：
  ```bash
  ssh ... Administrator@10.75.18.164 "powershell -NoProfile -Command \"Get-Content D:\LabPlatform\logs\labplatform.log -Tail 50 -Encoding UTF8\""
  ```
- 多条命令用 `&` 串联（cmd 语法），不要用 `&&` 或 `;`
- `scp` 传文件同样可用：`scp -i ./learnsite_colleague_key <本地文件> Administrator@10.75.18.164:"D:/LabPlatform/x"`

---

## 2. 服务器环境

| 项 | 值 |
|---|---|
| 系统 | Windows 10 专业版（64 位），OpenSSH Server |
| Node | `D:\Rich4Edu\nodejs\node.exe`，**v24.22.1**，**不在 PATH 中** |
| 磁盘 | D 盘约 188 GB 可用 |
| 已占用端口 | 80 / 8080 / 8081（IIS） |

- Node v24.22.1 满足 `package.json` 的 `engines: node >=22.13.0`，且支持 `node:sqlite`。
- 调用 Node **必须写完整路径**：`D:\Rich4Edu\nodejs\node.exe`（直接写 `node` 会报"不是内部或外部命令"）。
- 3000 端口空闲，本服务独占。

### 不要改动的既有服务

服务器上 IIS 已运行三个站点，**全部不得改动**：

| 站点 | 物理路径 | 绑定 |
|---|---|---|
| Default Web Site | `%SystemDrive%\inetpub\wwwroot` | `*:80` |
| LearnSite | `D:\LearnSite\site` | `*:8080` |
| Rich4Edu | `D:\Rich4Edu\site` | `*:8081` |

`D:\Rich4Edu` 与 `D:\LearnSite` 目录同样不要动（前者含本项目要用的 node.exe）。

---

## 3. 部署路径与启动

### 部署路径

```
D:\LabPlatform\website
```

目录结构（工作目录必须是项目根）：

```
D:\LabPlatform\website\
├── server.js            # 主入口
├── admin-auth.js        # 登录、会话、账号管理、改密
├── admin-store.js       # SQLite 管理员库 + 默认账号初始化
├── site-settings.js     # 全站标题读写
├── package.json / package-lock.json
├── public\              # 前端静态资源
├── data\                # admins.sqlite / subsites.json / site-settings.json
├── subsites\            # 子网站内容（各子站一个以时间戳命名的目录）
├── uploads\             # 上传临时目录（启动时自动创建）
└── node_modules\        # 随包部署，不在服务器上安装
```

`D:\LabPlatform\start-labplatform.cmd`（启动脚本）
`D:\LabPlatform\logs\labplatform.log`（日志）

### 启动方式

通过 Windows 计划任务常驻：

| 项 | 值 |
|---|---|
| 任务名 | `LabPlatform` |
| 运行身份 | `SYSTEM` |
| 权限 | RunLevel Highest |
| 触发器 | 开机自启（`MSFT_TaskBootTrigger`） |

`start-labplatform.cmd` 内容：

```bat
cd /d D:\LabPlatform\website
D:\Rich4Edu\nodejs\node.exe server.js >> D:\LabPlatform\logs\labplatform.log 2>&1
```

**工作目录必须是项目根** —— `server.js` 使用相对路径 `'public'`、`'subsites'`、`'data'`、`'uploads'`（如 `express.static('public')`）。若从别的目录启动，静态资源会全部 404。

---

## 4. 运维操作

全部在服务器 PowerShell 中执行。

### 启动 / 停止 / 重启

```powershell
Start-ScheduledTask -TaskName 'LabPlatform'    # 启动
Stop-ScheduledTask  -TaskName 'LabPlatform'    # 停止
# 重启 = 先 Stop 再 Start
```

已实测：停止后 3000 端口释放，重新启动后恢复 200，可重复启停。

### 查看日志

日志为 **UTF-8**、追加写入：

```powershell
Get-Content D:\LabPlatform\logs\labplatform.log -Tail 50 -Encoding UTF8
```

在远程 cmd 下直接 `type` 该文件会显示乱码（控制台按 GBK 渲染），这是显示假象，文件本身是合法 UTF-8。请用上面的 `-Encoding UTF8` 读取。

### 查看监听与进程

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess
Get-Process -Id <OwningProcess>
```

### 防火墙

入站规则已存在，**无需重复创建**：

| 项 | 值 |
|---|---|
| DisplayName | `LabPlatform-3000` |
| 方向 / 动作 | 入站 / Allow |
| 协议 / 端口 | TCP / 3000 |
| 状态 | Enabled |

> 注意：`netsh advfirewall firewall add rule` 创建的规则，其 `Name` 是 GUID，`DisplayName` 才是 `LabPlatform-3000`。用 `Get-NetFirewallRule -Name` 查不到，应使用 `Get-NetFirewallRule -DisplayName 'LabPlatform-3000'`。

如需重建：

```powershell
netsh advfirewall firewall add rule name="LabPlatform-3000" dir=in action=allow protocol=TCP localport=3000
```

### 对外访问地址

```
http://10.75.18.164:3000
```

| 路径 | 说明 |
|---|---|
| `/` 或 `/index.html` | 首页（子网站列表，按年级筛选） |
| `/login.html` | 管理员登录 |
| `/admin.html` | 管理后台 |
| `/api/subsites` | 子网站列表 JSON（当前 124 条） |
| `/api/site-settings` | 全站标题读写 |
| `/subsites/<id>/<defaultPage>` | 各子网站内容（`defaultPage` 含中文，URL 需编码） |

---

## 5. 部署注意事项（重要）

### 5.1 服务器上不要执行 `npm install`

`node_modules` 随包一起部署。服务器能否访问 npm 源未经验证，且 `bcrypt` 是原生模块、重新编译易失败。直接把本地已验证可用的 `node_modules` 传上去。

### 5.2 打包必须用 PowerShell `Compress-Archive`

**Windows 自带 `tar.exe`（bsdtar 3.5.2 / libarchive 3.5.2）会静默丢文件且不报错。**

2026-12-07 部署时实测：`tar -cf` 打包产出 4837 个文件，比源目录少 1 个（`node_modules\array-flatten\LICENSE`），退出码 0、无任何警告；而单独打包该目录却正常。

正确做法：

```powershell
Compress-Archive -Path 'D:\实验平台\website\*' -DestinationPath 'D:\tmp\labplatform.zip'
```

注意 `Compress-Archive` 产物**没有顶层 `website/` 前缀**，解压时解压到 `D:\LabPlatform\website` 即可；否则内容会散落在 `D:\LabPlatform` 根。

### 5.3 传输后必须校验

不要信任打包工具的自述结果。在服务器上做全量比对：

```powershell
# 文件数
(Get-ChildItem D:\LabPlatform\website -Recurse -File).Count

# 逐文件 SHA256
Get-ChildItem D:\LabPlatform\website -Recurse -File |
  ForEach-Object { Get-FileHash $_.FullName -Algorithm SHA256 } |
  Export-Csv D:\tmp\hash.csv -NoTypeInformation -Encoding UTF8
```

与本地同法生成的清单比对。要求：**缺失 0、不一致 0**。

### 5.4 中文文件名不得乱码

项目含大量中文文件名与目录名（124 个子网站，如 `subsites\1768742604304\互联网发展靠创新\index.html`）。

- 校验路径清单两端一致，确认中文名全部在位
- 访问中文路径 URL 时需 URL 编码
- 排查时注意：远端 cmd 的 `dir` / `type` 输出在本地终端可能显示为乱码，属显示编码问题，用 PowerShell + UTF-8 读取确认

### 5.5 不要修改项目源码

部署过程中不得改动 `server.js` 等源文件。如需调整端口，改 `server.js` 的 `PORT` 常量属于代码变更，应另行评审。

---

## 6. 已知数据问题

两个问题**均源于原始压缩包 `website.rar` 损坏，不是部署引入**。已核实服务器与本地源目录文件数一致（`1781228990542` 两端均 100 个文件）。

### 6.1 子网站 `1781228990542` —— 文物保护新手段（图形化程序版）

RAR 包在该目录的 `actuator-refined-final-off.png` 处报 `Truncated data in huffman tables`，导致 63 个文件解不出。实际影响：

| 文件 | 状态 | 影响 |
|---|---|---|
| `index.html` | 存在（16844 字节） | 页面可打开，HTTP 200 |
| `styles.css` | **缺失** | 排版错乱 |
| `script.js` | **缺失** | 交互失效 |
| `hua1.png` | **缺失** | 缺一张图 |
| `发布端.mp` / `订阅端.mp` | **缺失** | 缺两个视频 |
| `hua.png` / `hua2.png` / `hua3.png` | 存在 | 正常 |
| `mindplus-m10-parser.js` | 存在 | 正常 |

**修复需从源头重新打包该子网站**，无法在服务器端补救。

### 6.2 子网站 `1787889174513` —— k20人脸解锁仿真

`index.html` 为 **0 字节**空文件：HTTP 返回 200，但浏览器显示白屏。该目录只有 `index.html`（0 字节）和 `2.py`（25410 字节），本地源同样如此。

该子网站在 `/api/subsites` 列表中可见，用户点进去是白屏。**修复需补齐 `index.html` 内容。**

### 6.3 非问题的占位图片

以下 3 个子网站首页引用了不存在的图片文件，是**教学内容故意留白**，样式表与脚本均正常加载，无需处理：

| 子网站 ID | 名称 | 缺失的占位文件 |
|---|---|---|
| `1772240151327` | 网页和代码的关系 | `图片.jpg` |
| `1772757873163` | 利用css格式文件美化网页 | `style.css`（另有正常 styles.css）、`photo.jpg` |
| `1773967554075` | css代码集锦 | `your-image.jpg` |

---

## 7. 管理员账号

| 项 | 值 |
|---|---|
| 登录页 | `http://10.75.18.164:3000/login.html` |
| 管理后台 | `http://10.75.18.164:3000/admin.html` |
| 账号 | `admin` |
| 密码 | `123456` |

> **安全提示**：`123456` 是弱密码。该服务监听 3000 端口且在局域网内可直接访问，**生产环境务必修改**。修改方式：登录后台 → 「修改密码」（新密码至少 6 个字符、不超过 72 个 UTF-8 字节）。

### 账号存储机制

- 数据库：`data/admins.sqlite`，表 `admins(username TEXT PRIMARY KEY, password TEXT)`
- `password` 保存 **bcrypt 哈希**（不可逆），不存明文
- 启动时自动建库建表；**仅在表为空时**创建默认账号 `admin / 123456`，重启不会覆盖已有密码
- 登录会话有效期 8 小时，存内存，服务重启后需重新登录

### 重置密码 / 增删管理员（服务器端脚本）

如忘记密码，可在服务器上直接操作数据库。**操作前先备份**：

```powershell
Copy-Item D:\LabPlatform\website\data\admins.sqlite D:\LabPlatform\website\data\admins.sqlite.bak_$(Get-Date -Format yyyyMMdd)
```

然后写一个临时脚本（放 `D:\LabPlatform\` 下，用完删除），用项目自带的 bcrypt 生成哈希：

```js
// D:\LabPlatform\reset_admins.js
const base = 'D:/LabPlatform/website';
const bcrypt = require(base + '/node_modules/bcrypt');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(base + '/data/admins.sqlite');
db.exec('PRAGMA busy_timeout = 10000;');
const hash = bcrypt.hashSync('新密码', 10);

db.exec('BEGIN IMMEDIATE');
try {
  db.prepare("DELETE FROM admins WHERE username <> 'admin'").run();   // 可选：只保留 admin
  const c = db.prepare("SELECT COUNT(*) AS c FROM admins WHERE username='admin'").get().c;
  if (c === 0) db.prepare("INSERT INTO admins (username,password) VALUES ('admin',?)").run(hash);
  else db.prepare("UPDATE admins SET password=? WHERE username='admin'").run(hash);
  db.exec('COMMIT');
} catch (e) { db.exec('ROLLBACK'); throw e; }
finally { db.close(); }
```

执行：`D:\Rich4Edu\nodejs\node.exe D:\LabPlatform\reset_admins.js`

**注意**：账号数据改动即时生效，无需重启服务。

### 通过 API 修改（已知当前密码时）

```bash
curl -c cookies.txt -X POST http://10.75.18.164:3000/api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"旧密码"}'

curl -b cookies.txt -X PUT http://10.75.18.164:3000/api/site-settings \
  -H "Content-Type: application/json" \
  -d '{"title":"信息课学习实验平台"}'
```

> **Windows 下用 curl 传中文会乱码**（Windows 终端按 GBK 发出请求体，服务端按 UTF-8 解析）。传中文请改用 Python `requests` 或 PowerShell `Invoke-RestMethod`，并确保以 UTF-8 编码。

---

## 8. 快速自检清单

部署完成后逐项确认：

- [ ] 文件数与 SHA256 与本地一致（缺失 0、不一致 0）
- [ ] 11 个关键文件存在：`server.js`、`admin-auth.js`、`admin-store.js`、`site-settings.js`、`package.json`、`package-lock.json`、`public\index.html`、`public\login.html`、`public\admin.html`、`data\admins.sqlite`、`data\subsites.json`、`data\site-settings.json`
- [ ] 计划任务 `LabPlatform` 存在且为 Ready
- [ ] `Get-NetTCPConnection -LocalPort 3000 -State Listen` 有监听
- [ ] 服务器本机 `curl http://127.0.0.1:3000/` → 200
- [ ] 服务器本机 `curl http://127.0.0.1:3000/api/subsites` → 200 + JSON 数组
- [ ] 防火墙规则 `LabPlatform-3000` 为 Enabled
- [ ] **从本地机器**访问 `http://10.75.18.164:3000/` → 200（外网可达性必须从外部验证，服务器本机自测不能证明）
- [ ] 中文子网站路径可访问，无乱码
- [ ] 抽查 `/login.html`、`/admin.html` → 200
- [ ] IIS 三个站点仍为 Started（未受影响）
