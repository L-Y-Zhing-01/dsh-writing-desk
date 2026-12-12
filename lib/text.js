/**
 * 正文排版用的纯文本处理。
 *
 * 写作台的正文以纯文本保存：一段一行。编辑器和外部导入的内容常常带着
 * 段落之间的空行（`\n\n`），保存时统一压掉，文件在资源管理器 / 其它
 * 编辑器里就是紧凑的“一行一段”，复制到发布后台时也不会多出空行。
 */
export function stripEmptyLines(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .join('\n')
}