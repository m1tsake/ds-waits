# DS Waits

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 用的接话插件。适合习惯把一个问题拆成几条消息发的人。

比如，先发「第一项是 67，我还没说完」，接着发「第二项是 24，帮我算总和」。插件会在模型开始回答前留出补发时间，让它一次看到两条消息。每条原文和消息 ID 都会保留。

等待时会显示累计秒数。想提前结束等待，点「立即回答」即可，无需再发一条消息。

![等待中显示累计秒数和立即回答按钮](assets/waiting.png)

## 选一个版本

[下载最新 Release](https://github.com/m1tsake/ds-waits/releases/latest)。两个包是同一个插件，选一个安装即可。

| 安装包 | 默认由谁判断 | 适合谁 |
| --- | --- | --- |
| [轻量版](https://github.com/m1tsake/ds-waits/releases/download/v0.1.1/ds-waits-0.1.1-lite.tgz) | dsh 的 DeepSeek Flash 旁路请求 | 已经在 dsh 里使用 DeepSeek，希望少装东西 |
| [小爪爪版 · Windows x64](https://github.com/m1tsake/ds-waits/releases/download/v0.1.1/ds-waits-0.1.1-paws-win-x64.tgz) | 本机 [PAWS v0.4](https://github.com/m1tsake/paws) | 想在本地判断，不想为判断额外调用云端模型 |

小爪爪版包含 CPU 模型、Python 3.12 和推理依赖，安装后无需自行配置 Python。两个版本都由 dsh 的主模型生成最终回答。将判断放在本机并不会让主对话离线。

## 安装

在 dsh 的插件管理页选择本地安装包，或在下载目录用下面的命令安装到 Web 配置。若服务已经启动，安装后重启。以下两条安装命令只运行一条。

```powershell
# 轻量版
dsh plugin --profile web add ./ds-waits-0.1.1-lite.tgz

# 小爪爪版
dsh plugin --profile web add ./ds-waits-0.1.1-paws-win-x64.tgz
```

### 通过「发现」安装

仓库根目录的 [index.json](index.json) 是 DSH 插件索引，当前列出的是轻量版的 Git 安装源，不含小爪爪版。

1. 开启实验性插件 **自定义插件索引**。
2. 到 **插件 → 发现 → 添加索引源**，填入：

   ```text
   https://raw.githubusercontent.com/m1tsake/ds-waits/main/index.json
   ```

3. 在「发现」里找到 **DS Waits**，确认来源后安装。

也可以把 Git 仓库本身作为索引源：`git+https://github.com/m1tsake/ds-waits.git`。

运行 `dsh web`，进入「插件 → 已安装插件 → ds-waits」，点击详情里的 **ds-waits** 配置行。也可以通过底部的插件列表进入。配置只对所安装的 profile 生效，Web 与桌面客户端各自独立。

切换版本时先执行 `dsh plugin --profile web remove ds-waits`，再安装另一个包。卸载也用这条命令。独立密钥由 dsh 单独保存，如不再使用，请在卸载前移除。

## 调整接话习惯

| 预设 | 最短静默时间 | 普通等待上限 |
| --- | ---: | ---: |
| 快一点 | 350 毫秒 | 3 秒 |
| 均衡（默认） | 700 毫秒 | 8 秒 |
| 多等一会 | 1.5 秒 | 15 秒 |

- 两个时间都能单独修改。每次补发会重新计时。达到上限后开始主对话，模型生成时间另算。
- 打开「遇到问号」后，末尾是「？」或「?」的消息在静默时间结束后直接放行。
- 需要明确控制时，单独发送「先别回」，补充完再单独发送「可以了」。两个口令均可自定义。也可以说「等我说好了你再回答」。明确等待期间不发判断请求，不受普通等待上限限制。「等待中 · 5 秒」显示本轮累计等待时间，补发会重新计算放行时机，显示的秒数继续累加。点「立即回答」直接放行这一轮已发送的文字，不发送输入框中的草稿；点「停止生成」可中断。
- 点击「保存偏好」从下一轮生效。「恢复默认」后再保存才会写入。关闭「合并连续发送的文字」可临时停用插件。

## 判断方式与数据

**自动选择**优先使用已安装的 PAWS，没有模型时走 dsh 的 DeepSeek 通道。小爪爪启动或推理失败时退回定时接话，不会因此切到云端。也可以指定仅用 PAWS、沿用 dsh、独立 API Key 或只按时间等待。

**沿用 dsh** 通过 dsh 的模型服务调用 DeepSeek Flash，使用当前会话的 DeepSeek 账号或官方 API 通道。已经能在当前配置中使用该通道时，无需再输入 Key。插件不读取账号令牌。其他提供方无法复用时会退回定时接话。

**独立 API Key** 在配置页输入并点击「保存密钥」，再保存判断方式。该密钥通过 dsh 凭据库保存为 `DS_WAITS_API_KEY`，只用于请求 `https://api.deepseek.com/chat/completions`，不改变主模型。保存和移除密钥立即生效。

云端判断会额外消耗额度。每次静默后最多发送本批最近 12 条文字，每条取末尾 800 个 UTF-16 代码单元。判断请求不附带完整历史、附件或工具。补发会取消旧判断并重新计时，已发出的请求仍可能计费。收到 WAIT 后，同一批不会反复查询。判断失败时不再额外重试，转交主对话。

## 适用范围

验证环境为 Windows x64、DeepSeek Harness 0.3.0-rc.4 的 Web 和 headless 配置。只处理第一步的纯文字输入。等待期间提交的插话和排队文字会合并，独立任务请等前一轮开始生成后再提交。等待口令期间请勿夹入附件，如遇冲突先停止再提交。插件不读取未发送的草稿，也不改变正在执行的工具。

## 开发

- 源码来自 [WAIT](https://github.com/m1tsake/WAIT-awaits-its-turn) 的接话实验。Node.js 22 及以上可用 `node --test tests/dsh.test.mjs` 运行单元测试。
- 在源码目录用 `dsh plugin --profile headless add .` 安装，再运行 `dsh headless --patch ./tests/smoke.yml --json "等我说可以了你再回答"`。本地回声测试会补发两条消息，预期输出 `WAITUP_SMOKE_OK` 和 `completed`。测试补丁仅用于隔离环境。
- `node scripts/pack.mjs` 输出轻量版。另传一个已备好的 PAWS 运行目录作为参数，可同时打包 Windows 版。需要系统提供 tar。运行目录包含 `ort4.py`、`tokenizer.json`、`paws-v0.4-mixed-onnx/`、`python/`、`runtime/` 及第三方许可，详见完整版中的 `paws/THIRD-PARTY.md`。
- 自备 PAWS 时，可将 `WAITUP_PAWS_DIR` 设为包含 `ort4.py` 的可信绝对目录，并用 `WAITUP_PAWS_PYTHON` 指定解释器。重启 dsh 后生效。

插件代码使用 [MIT + NO CLAUDE（MITNC-1.0）](LICENSE)。PAWS、基础模型及运行库的许可与声明随小爪爪版提供。本项目为第三方插件。
