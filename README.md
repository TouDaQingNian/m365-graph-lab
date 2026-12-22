# Word 报告大纲生成器

把标题和章节数组转换为可粘贴到 Word 的纯文本大纲。它不修改文件，也不上传内容。

运行 node --test tools/word-outline/outline.test.mjs。

真实 Office 集成可把结果写入 Word 文档 API 创建的段落中，当前测试使用合成标题和章节。
