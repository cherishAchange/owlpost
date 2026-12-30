# 阿咕邮局 · OwlPost 隐私政策 / Privacy Policy

适用于 OwlPost 0.5.0 · 2026-12-30

## 扩展如何处理对话

OwlPost 只在豆包、Gemini、ChatGPT 和 DeepSeek 的受支持网页上运行。为显示操作入口、定位回答和核对投递结果，扩展会在浏览器中读取相关页面的会话地址、问答内容、消息标识和编辑框状态。检视或续聊时，扩展通过网页的复制功能读取所选问答，在内存中暂存并生成预览。扩展不申请系统剪贴板读写权限。

确认发送后，扩展会在你选择的目标网站中填入预览文字并尝试发送。目标网站从文字填入时起就可能处理这些内容，即使发送未成功。请在确认前检查预览，移除不希望交给该网站的信息。目标网站使用你已登录的账号，其数据处理适用该网站的隐私政策。添加书签不会将对话转发给其他网站。

## 在本机保存什么

- Chrome 本地扩展存储保存界面偏好、接力记录和书签，包括会话地址、短标题、备注、时间、轮次关系、置顶状态以及用于匹配消息和内容的哈希值。标题和备注可能包含敏感内容。扩展不把回答全文写入历史记录。
- 选轮缓存仅在当前页面临时使用。浏览器会话存储保存用于复用阅读页的标签页标识。
- 扩展没有自建中转服务器，不向开发者上传对话或使用统计，不出售用户数据，也不用于广告。

## 删除与联系

可在侧边栏移除记录或书签。卸载扩展可清除扩展本机数据。已发往 AI 网站的对话需要在相应网站管理或删除。可通过 [GitHub Issues](https://github.com/cherishAchange/owlpost/issues) 提出隐私问题。该页面公开，请勿粘贴私人对话、会话链接或账号信息。

## English

OwlPost 0.5.0 · December 30, 2026

OwlPost reads conversation URLs, messages, identifiers and editor state on supported Doubao, Gemini, ChatGPT and DeepSeek pages to show controls, locate answers and check delivery. For reviews and follow-ups, it uses the site's copy controls to prepare a preview in memory. It requests no system clipboard permissions.

After you confirm, OwlPost fills the preview text into your chosen site using your signed-in session and attempts to send it. The site may process the text as soon as it enters the editor, even if submission fails. Check the preview before confirming. Each provider's own privacy policy applies. Bookmarking does not forward your conversation.

Chrome's local extension storage holds preferences, relay history and bookmarks, including URLs, short titles, notes, timestamps, turn relationships, pins and matching hashes. Titles and notes may be sensitive. History does not store full answers. Selected turns are cached temporarily on the page. Session storage holds tab identifiers for reopening conversations. OwlPost has no relay server, sends no conversations or analytics to the developer, and does not sell data or use it for advertising.

Remove records or bookmarks in the side panel, or uninstall the extension to clear its local data. Manage conversations already sent to a provider on that provider's site. For questions, use [GitHub Issues](https://github.com/cherishAchange/owlpost/issues). Please keep private conversations, links and account details out of public reports.
