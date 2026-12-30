# 阿咕邮局 · OwlPost

**阿咕替你捎话，也替你记路。** 在豆包、Gemini、ChatGPT 和 DeepSeek 之间传递选中的问答，换个模型接着聊。点侧栏里的接力记录或书签，就能回到原回答。

**Meet Agu, the owl behind OwlPost.** Bring selected turns to another AI for a second opinion or to keep chatting. Use the side panel to follow the conversation back to the original answer.

[下载 Chrome 扩展 v0.5.0](https://github.com/cherishAchange/owlpost/releases/download/v0.5.0/owlpost-0.5.0-chrome.zip) · [下载中英双语字幕演示视频 / Demo with Chinese and English subtitles (1080p · 2:28)](https://github.com/cherishAchange/owlpost/releases/download/v0.5.0/OwlPost-promo-with-music-compressed.mp4) · [隐私政策 / Privacy](PRIVACY.md)

## 快速安装 / Quick start

1. 下载上方的 `owlpost-0.5.0-chrome.zip`，解压到准备长期保留的文件夹。
2. 在 Chrome 打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。
3. 刷新已经打开的 AI 网页。在回答下方找到猫头鹰，试试「再看一眼」。点击工具栏的 OwlPost 图标可打开侧边栏。

Download and extract the Chrome ZIP. Open `chrome://extensions/`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`. Reload your AI tabs and hover over the owl below an answer.

扩展使用你在各网站已登录的账号和当前模型。确认后，预览文字会交给你选择的网站。发送前请检查是否包含敏感信息。

### 切换语言 / Language

侧栏右上角的语言菜单提供「跟随浏览器」「简体中文」和「English」。默认跟随 Chrome，中文环境显示简体中文，其他环境显示英文。选择保存在本机，所有已加载本版扩展的模型页面会同步更新。Chrome 自带的工具栏标题和扩展管理页按浏览器语言显示。

切换语言会更新猫头鹰的三项操作、侧栏、提示、预览和内置检视与追问模板。提问、回答、自定义输入、书签标题和备注保留原文。可用英文接续以前的中文检视，也可随时切回中文。详见[双语验收记录](docs/validation/languages.md)。

To switch languages, open the language menu at the top right of the side panel and choose **English**, **简体中文** or **Browser default**. Hover over Agu below an answer for **Review**, **Continue** and **Bookmark**. Changing languages updates the interface and built-in prompts. Your conversations, notes and custom instructions stay in their original language.

### 从一次检视开始

在原页正常提问。把鼠标移到回答下方的猫头鹰阿咕身上，它会向右飞走，留下「再看一眼」「接着聊」「书签」。触屏可轻点，键盘可用 Tab 聚焦后按 Enter 展开。移开鼠标后操作保留，其他回答仍可单独展开。单击对应回答的正文，或在该轮操作上按 Esc，即可召回阿咕。选轮期间点击正文不会收起勾选条。展开与召回都不会复制或发送内容。

需要复核时点「再看一眼」。从其余三家中选择目标厂商，再选择核对事实、找找例外、换个角度，也可以改写要求。扩展会依次调用原页的问题和整条回答复制按钮。展开预览核对拼装文字，确认后在另一家的新会话中模拟粘贴，核对草稿后尝试发送一次。

ChatGPT 有时会在首页恢复上一次的草稿。发现旧稿时，扩展会在粘贴前停下。请自行保存需要的内容，清空后在两分钟内点「已清空，发送本次检视」或「已清空，发送本次续聊」。关闭提示即可取消。扩展不会自行删除草稿。

模拟粘贴会把纯文本交给真实编辑框，列表、代码和表格按目标网页自己的粘贴规则排版。DeepSeek 使用原生文本域，直接通过输入事件填写一次再逐字核对，避免超长文本触发粘贴转附件。扩展不申请剪贴板权限，在本次复制时短暂接收页面准备写入的文本。网页仍可能显示复制成功，若厂商改变复制方式也可能影响系统剪贴板。

看到「阿咕出发了」时，请到新标签页确认发送状态。目标页回显匹配、有独立会话地址且记录保存成功后，才会提示「已送达」。首问与检视提示唯一匹配时，扩展在回答停止变化约 1.5 秒后自动关联。同一条回答继续输出会更新摘要，确认接续时固定本次使用的版本。以前手动确认的版本继续保留。已收录但无法匹配回答版本时，仍可从侧边栏打开会话。

如果 Gemini 点击发送后仍停在首页，请勿重复发送。请在 5 分钟内从同一标签页的最近对话中打开对应结果，期间不要刷新。扩展会核对该会话的唯一提问，匹配后才收录。刷新或关闭标签页会结束核对。

豆包生成正式会话地址后才会收录。若旧版记录回跳到首页，请从豆包历史中打开对应会话。扩展唯一匹配到失效记录时，点击「修复回跳」即可更新地址，无需重发。

回到原回答可再发起并列检视，从已记录的结果发起则接续上一轮。接续时只带原问题、本轮结论和新要求。

### 跨厂商接着聊与会话书签

- **跨厂商接着聊**。点「接着聊」进入选轮模式，扩展通过原生复制读入当前轮并自动勾选。已展开的操作切换成勾选条，其他猫头鹰留在树枝上，点猫头鹰或旁边的「加入续聊」都能勾选或取消。右下角的收纳坞支持定位轮次、选最近 3 轮或全选已加载轮次。预览始终按原会话先后顺序排列。选择目标厂商，填写下一问或使用快捷模板，确认后扩展会在目标站新会话模拟粘贴并尝试发送一次。按 `Esc` 退出选轮或确认交给目标页后，各轮恢复各自原来的展开状态，清空本次选轮缓存。收录后可在侧边栏「接力记录」里点击「源 #N」跳回任意源轮次。
- **豆包长会话选轮**。页面滚动后卸载的已选问答仍列在收纳坞，标为「已缓存」，可以取消。「最近 3 轮」和「全部已加载」会追加当前已加载的问答，保留之前的选择。追问窗口会列出使用勾选时副本的轮次，这时无法核对原页是否有新变化，请展开预览核对。重新加载后若检测到位置或内容变化，需重新勾选。副本仅在当前页本次选轮期间保留。
- **会话书签**：点回答下方的「书签」即可收藏当前这一轮问答。书签直接读取页面定位与渲染摘要，**不触发原生复制按钮，也不影响剪贴板**。再次点击已点亮的「已加书签」（或从侧边栏「书签」栏编辑）可改写标题、添加最多 80 字的一句话备注或移除书签。书签独立保存与计数，不计入检视轮次。

侧边栏顶部分为「接力记录」（串联检视与跨厂商接着聊，分别统计次数）与「书签」两栏，均支持搜索、置顶、移除和 8 秒内撤销。屏幕内最靠下的一处入口有轻微呼吸光，可在侧边栏右上角关闭。系统开启「减少动态效果」后，展开时也会跳过飞行动画。移除本机记录不会删除厂商网页上的对话。

### 从侧边栏回看

- 「当前会话」可重新定位回答，「已打开」会切换到本窗口已有的标签页。箭头表示该会话尚未在本窗口打开。
- 点击书签后，扩展会把回答开头滚到可见区域，确认可见后再提示「已定位」。豆包长会话会自动翻页查找尚未加载的问答。手动滚动或切换标签可中断查找。若超出查找范围，可先滚到目标附近，再点「重新定位」。
- 回看未打开的会话时，四家厂商各自复用一个由扩展创建的阅读页。手动打开的页面、发起新检视的页面和按住 ⌘ 或 Ctrl 点击记录另开的对照页都不会被改到其他会话。
- 开始编辑、手动换会话或检测到草稿、生成迹象时，扩展会保留原页。无法确认编辑框为空时也会另开阅读页。标签页复用不跨窗口。

### 数据与限制

- 需要 Chrome 的侧边栏、本地存储权限及 `www.doubao.com`、`gemini.google.com`、`chatgpt.com` 和 `chat.deepseek.com` 四个站点的页面访问权限。没有自建转发服务。确认发送后，目标厂商会收到预览中的文字。
- 仅为发起并确认回显的检视与跨厂商接着聊保存问题/追问短标题、会话地址、消息与内容摘要、时间、类型和轮次关系；书签仅保存短标题、可选短备注（最多 80 字）与单轮定位摘要。标题与备注可能含敏感信息。本机不保存回答全文，不导入验证扩展的数据。
- 需要问题和整条回答都有可识别的原生复制按钮。图片、附件、动态组件、公式和复杂排版可能缺失。发送前检查预览，避免跨厂商传递敏感内容。
- ChatGPT 和 DeepSeek 主要在中文网页的普通会话验收，英文站点的控件变体尚未全面实测，比较回复、生成中的临时回答不会作为正式答案收录。已有草稿、内容缺失、用户介入或按钮不唯一时停止。排版变化按段落内容核对，无法保证所有细节不变。发送后若未确认，请先检查目标页，不会自动重发。
- 回跳依赖原账号、会话地址、消息标识和版本摘要。历史消息未加载、回答重新生成、页面改版或多账号地址变化都可能影响定位。未匹配时停在会话页，保留原索引。旧版正文摘要与原生复制结果可能不同，旧记录可能无法高亮或接续。

### 开发与验证

使用 Node.js 24，执行 `npm ci` 和 `npm run build`，然后在 Chrome 加载 `.output/chrome-mv3`。已安装该目录的用户可在扩展管理页找到「阿咕邮局 · OwlPost」并点击「重新加载」，再刷新模型页面。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | WXT 开发模式 |
| `npm run compile`、`npm test` | 类型检查与业务回归 |
| `npm run test:build` | 构建并检查清单、后台消息和存储 |
| `npm run test:browser` | 独立 Chromium 加载扩展，使用本地模拟页面回归四站接力。需要 OpenSSL，首次运行前用 `npx playwright-core install chromium` 安装浏览器 |
| `npm run test:chatgpt`、`npm run test:deepseek` | 单独运行两组新增的隔离浏览器用例 |
| `npm run test:validation` | 回放独立验证工具的历史用例 |
| `npm run zip` | 生成可分发的本地压缩包 |

正式入口在 [entrypoints](entrypoints/)，问答读取、发送、界面和记录逻辑在 [src](src/)，回归用例在 [tests](tests/)。[validation](validation/) 保留可复用的验证工具，不随扩展发布。

[版本进展与文档目录](docs/README.md#版本进展) · [本版验证与真站验收](docs/validation/four-sites.md) · [交互原型](docs/design/preview.html)

## 许可 / License

代码与技术文档采用 [MIT 许可证](LICENSE)。宣传视频、配乐和品牌素材保留权利，详见[素材与品牌说明](NOTICE.md)。

Code and technical documentation are MIT licensed. The promotional video, music and brand assets are excluded. See [NOTICE](NOTICE.md).
