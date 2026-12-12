const STOP_WORDS = new Set([
  '一个', '自己', '没有', '什么', '已经', '还是', '就是', '这个', '那个', '这样', '那样',
  '因为', '所以', '但是', '如果', '虽然', '然后', '于是', '可以', '不是', '他们', '我们',
  '你们', '时候', '现在', '知道', '看见', '起来', '出来', '过来', '过去', '一下', '有些',
  '一直', '只是', '这样', '那样', '似乎', '仿佛', '忽然', '突然', '终于', '或者', '而且',
])

export function analyzeText(text) {
  const value = String(text || '').replace(/\r\n?/g, '\n')
  const paragraphs = value
    .split(/\n+/g)
    .map((item) => item.trim())
    .filter(Boolean)
  const sentences = value
    .split(/[。！？!?…]+/g)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  const lengths = sentences.map((item) => Array.from(item.replace(/\s+/g, '')).length)
  const totalChars = lengths.reduce((sum, n) => sum + n, 0)
  const avgSentence = lengths.length ? totalChars / lengths.length : 0
  const sorted = [...lengths].sort((a, b) => a - b)
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0

  const dialogueParagraphs = paragraphs.filter((item) => /[“”「」『』"]/.test(item))
  const punctuation = {
    comma: (value.match(/[，,]/g) || []).length,
    period: (value.match(/[。.]/g) || []).length,
    question: (value.match(/[？?]/g) || []).length,
    exclaim: (value.match(/[！!]/g) || []).length,
    ellipsis: (value.match(/…{1,2}|\.{3,}/g) || []).length,
    dash: (value.match(/[—–-]{1,2}/g) || []).length,
  }

  const counts = new Map()
  for (const match of value.matchAll(/[\u4e00-\u9fff]{2,4}/g)) {
    const word = match[0]
    if (STOP_WORDS.has(word)) continue
    if (/^(.)\1+$/.test(word)) continue
    counts.set(word, (counts.get(word) || 0) + 1)
  }
  const topWords = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([word, count]) => ({ word, count }))

  const longSamples = sentences
    .filter((item) => item.length >= 18)
    .slice(0, 3)
  const shortSamples = sentences
    .filter((item) => item.length > 0 && item.length <= 10)
    .slice(0, 3)

  return {
    chars: totalChars,
    paragraphs: paragraphs.length,
    sentences: sentences.length,
    avgSentence: Math.round(avgSentence * 10) / 10,
    medianSentence: median,
    dialogueRatio: paragraphs.length ? Math.round((dialogueParagraphs.length / paragraphs.length) * 100) : 0,
    punctuation,
    topWords,
    longSamples,
    shortSamples,
  }
}

function formatPunctuation(stats) {
  const p = stats.punctuation
  return [
    `- 逗号 ${p.comma} 次，句号 ${p.period} 次，问号 ${p.question} 次，感叹号 ${p.exclaim} 次`,
    `- 省略号 ${p.ellipsis} 次，破折号/连接号 ${p.dash} 次`,
    p.exclaim + p.question > p.period * 0.6
      ? '- 疑问/感叹偏多，语气起伏明显。'
      : '- 以陈述句为主，情绪表达克制。',
  ].join('\n')
}

export function buildLocalMarkdown(name, stats) {
  const today = new Date().toISOString().slice(0, 10)
  const top = stats.topWords.length
    ? stats.topWords.map((item) => `${item.word}（${item.count}）`).join('、')
    : '样本不足，暂未提取到明显高频词。'
  return [
    `# 语气档案：${name || '未命名语气'}`,
    `更新：${today} · 本地统计版`,
    '',
    '## 一句话',
    `样本共 ${stats.chars} 字、${stats.paragraphs} 段；平均句长约 ${stats.avgSentence} 字，${stats.dialogueRatio >= 35 ? '对话密度较高' : '以叙述为主'}。`,
    '',
    '## 句法',
    `- 平均句长 ${stats.avgSentence} 字，中位句长 ${stats.medianSentence} 字`,
    stats.avgSentence > 24
      ? '- 长句为主，信息密度高，句间多用逗号推进。'
      : stats.avgSentence < 14
        ? '- 短句为主，节奏快，常用句号断开。'
        : '- 长短句交替，节奏相对均衡。',
    '',
    '## 用词',
    `- 高频词：${top}`,
    '- 本地版只做词频统计；用词偏好需要模型进一步归纳。',
    '',
    '## 标点与节奏',
    formatPunctuation(stats),
    '',
    '## 对话',
    `- 含对话段落约 ${stats.dialogueRatio}%`,
    stats.dialogueRatio > 50
      ? '- 对话推动为主，叙述穿插。'
      : '- 叙述为主，对话用于关键节点。',
    '',
    '## 叙事视角',
    '- 本地版未判断；请在编辑时补一句（第一人称 / 第三人称限知 / 全知）。',
    '',
    '## 意象与偏好',
    '- 需要模型或人工补充：常出现的物件、天气、空间、身体感受。',
    '',
    '## 避免',
    '- 套话式总结、排比堆砌、过度解释人物情绪。',
    '',
    '## 原句样例',
    ...(stats.longSamples.length ? stats.longSamples.map((item) => `> ${item}`) : ['> （样本不足）']),
    ...(stats.shortSamples.length ? stats.shortSamples.map((item) => `> ${item}`) : []),
    '',
  ].join('\n')
}