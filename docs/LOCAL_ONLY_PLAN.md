# VoxMinutes 本地化改造实施计划

状态：待实施。本文描述目标行为，不表示当前版本已经离线。

## 范围与边界

- 只支持随应用在本机运行的模型。不保留托管服务、用户填写的 OpenAI 兼容接口或局域网推理服务；不要把「云端」仅改为隐藏或禁用。
- 保留本地录音、音频导入、实时/文件转写、重新识别、翻译、摘要、TTS、悬浮字幕、历史和导出。保留本地模型导入、模型文件下载工具和 `llama-helper`。
- 联网例外按上一轮建议规划：用户主动下载模型、主动检查或安装软件更新。不得在启动、空闲、选择模型或推理时访问原业务服务；不得上传会议内容。若决定完全禁止联网，再单独移除这两个例外。构建时获取依赖不属于运行时联网。
- 本次处理仓库和客户端升级，不删除服务端账户，不迁移或清算账户余额。

## 实施顺序

### 1. 建立调用清单和回归基线

- 从 `frontend/src/app/layout.tsx`、`components/AppShell.tsx`（前端路径均相对 `frontend/src/`）以及 `frontend/src-tauri/src/lib.rs` 的启动任务和命令注册表向两端追踪。列出每个远程操作的 UI 入口、自动触发点、invoke/事件、网络目的地、配置与凭据位置。包含托盘、新手引导和历史页，不限于名字带 remote 的文件。
- 使用测试配置目录准备三套样本：全新安装；本地模型已安装且有会议；旧版本已登录、选择云模型且保存过历史和自定义 API 配置。只用虚构凭据，不提交真实用户数据库。
- **通过条件：**记录本地端到端基线、已有失败和可用的本地模型；所有网络用途分类为删除、用户主动下载/更新或本地进程通信。

### 2. 先实现升级迁移，再移除旧配置读取器

- 检查 `config.rs`、`summary/config.rs`、`database/repositories/`、Tauri 设置及前端持久化 stores。逐项列出将删除的键；按实际存储位置处理，不能整库清空或调用 `localStorage.clear()`。
- 在首次读取模型选择、启动后台任务之前执行幂等迁移：有效本地选择保持不变；远程选择改用已安装且兼容的本地模型，无模型则进入「待导入/下载」状态。删除本机 token、API key、服务器地址及云目录、积分缓存；迁移不请求服务端、不记录密钥值。
- **通过条件：**用三套样本离线启动两次；验证历史音频、分段、说话人标签、译文、摘要和已有模型路径未变，旧凭据不再保存。补上旧配置反序列化和重复迁移测试。

### 3. 按功能纵向切除云推理

每项同时改 Rust 分派、命令注册、前端调用和选项，分项验证，避免留下能被直接 invoke 的云接口。

| 功能 | 主要改动点 | 验证 |
|---|---|---|
| ASR | `audio/transcription/{engine,worker,remote_asr_provider,remote_asr_streaming_provider}.rs`、`audio/{quick_transcribe,retranscription}.rs` 和模型选择器；保留 sherpa-onnx / X-ASR | 实时录音、文件导入、历史重新识别各跑一次；保留旧会议说话人显示，不再展示仅云端可用的识别选项 |
| 翻译 | `translation/{commands,engine,remote,custom_api}.rs`、`lib/translationEngines.ts` 和翻译设置；只列本地引擎 | 实时字幕和独立翻译页使用已安装模型；无语言对时给本地提示 |
| 摘要 | `summary/{client,config,local,storage}.rs`、`components/history/SummaryDialog.tsx`、`components/settings/SummarySection.tsx`；保留 GGUF 和本地结果存储 | 生成新摘要、重新打开旧摘要；本机 sidecar 故障不触发网络回退 |
| TTS | `tts.rs`、`app/tts/page.tsx`、音色 stores；剔除云音色和远程合成分支 | 已安装音色可播放；旧默认云音色不会导致启动失败 |

上表 Rust 路径相对 `frontend/src-tauri/src/`。同时检查 `task_session.rs`：只删远程计量/结算，保留本地任务生命周期中仍被使用的部分。

### 4. 移除账号、商业推广和后台联网

- 删除 `app/account/` 及所有导航/重定向；移除 `LowCreditBanner.tsx`、`components/remote/`、积分估算、充值、领取积分、余额不足拦截。清理 `remoteCatalogStore`、`remoteModelChoiceStore`、`remoteConfigSync` 及订阅它们的组件。
- 重做 `components/onboarding/WelcomeDialog.tsx` 的首用路径：已装模型直接使用；未安装显示导入/下载，不强制登录或自动下载。设置页移除 `Remote*` 和 `CustomApiConfigForm`；检查历史、导出、关于页、反馈入口及 `lib/aiWebSites.ts` 是否还有推广或向第三方传递会议内容的路径。
- 移除 `RemoteMessages.tsx`、`ImportantNoticeBanner.tsx` 和 `remote_messages.rs` 的业务公告拉取；拆开 `UpdateBanner.tsx` 与 `useAppUpdater.ts` 的自动检查和手动更新，不能为了保留更新而继续订阅运营公告。
- 从 `api/{api,commands}.rs` 和 `lib.rs` 精确删除账号、目录、余额、远程配置命令与初始化逻辑。**不要整删 `api/`**：`api/api.rs` 同时定义本地历史使用的 `TranscriptSegment` 等类型。
- **通过条件：**未登录且断网时所有本地入口可用；访问旧账户入口不会进入失效登录流程；启动和空闲跨过原轮询周期时，没有业务请求或重复错误提示。

### 5. 清理交付物并执行发布验收

- 删除 `scripts/remote-asr/` 及其调用方；核对 Tauri 配置、构建脚本、依赖与锁文件，只移除云端专用项，不误删模型下载和更新需要的网络能力。
- 同步 `frontend/src/i18n/areas/`、各语言 `README*.md`、`docs/`、`legal/`、安装器协议和宣传截图；不再承诺云模型、注册赠分或充值。隐私说明区分本地推理和主动下载。检查 UI smoke 脚本对旧入口的依赖。
- 构建验证（仓库根目录，有原生依赖的环境，参照 `docs/DEV_COMMANDS.md`）：
  ```sh
  pnpm --dir frontend exec tsc --noEmit
  pnpm --dir frontend run build
  cargo check --workspace
  cargo test --workspace
  ```
- 静态复核：搜索步骤 1 记录的域名、命令名、存储键和多语言推广文案。对剩余命中逐项解释，例如旧数据迁移测试或本地 sidecar 地址；不以全仓 `remote` 零命中为目标。
- 动态复核：分别在断网和可记录出站连接的联网环境运行桌面应用及子进程。覆盖冷启动、空闲、录音到摘要、TTS、导出、重启后查看历史。缺模型时只提示，不后台请求；点击下载/更新时才出现对应的网络连接，且请求不携带会议内容或旧账户 token。
- **发布门槛：**以上升级样本、离线流程、网络检查和构建通过；记录验证平台和未覆盖平台。若某项因模型或系统依赖不可用而未测，标明阻塞，不以静态搜索代替运行验证。
