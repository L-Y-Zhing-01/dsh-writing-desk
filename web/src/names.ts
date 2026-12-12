const SURNAMES: Record<string, string[]> = {
  现代: ['林', '沈', '周', '许', '陈', '苏', '顾', '陆', '江', '温', '程', '方'],
  古风: ['谢', '裴', '萧', '沈', '顾', '陆', '苏', '楚', '容', '姜', '卫', '崔'],
  西幻: ['艾', '伊', '奥', '塞', '维', '卡', '洛', '米', '诺', '德'],
}

const GIVEN: Record<string, string[]> = {
  男: ['砚', '川', '屿', '舟', '寒', '彻', '衍', '珩', '观', '澜', '野', '默', '临', '晏'],
  女: ['雾', '棠', '宁', '晚', '栀', '遥', '眠', '微', '泠', '昭', '禾', '沅', '知', '笙'],
  中性: ['青', '言', '一', '白', '南', '星', '云', '归', '原', '若', '迟', '野'],
}

function pick<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)]
}

export function generateNames(style = '现代', gender = '男', count = 16): string[] {
  const surnames = SURNAMES[style] || SURNAMES['现代']
  const given = GIVEN[gender] || GIVEN['中性']
  const out = new Set<string>()
  let guard = 0
  while (out.size < count && guard < 300) {
    guard += 1
    const len = Math.random() > 0.35 ? 2 : 1
    let name = pick(surnames)
    for (let i = 0; i < len; i += 1) name += pick(given)
    out.add(name)
  }
  return [...out]
}
