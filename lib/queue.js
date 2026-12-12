/**
 * 同一个 key 的任务串行执行，避免读写同一份文件时互相覆盖。
 * 队列在任务结束后自动清理，不会长期占用内存。
 */
const queues = new Map()

export function enqueue(key, task) {
  const previous = queues.get(key) || Promise.resolve()
  const next = previous.catch(() => {}).then(task)
  queues.set(key, next)
  next
    .finally(() => {
      if (queues.get(key) === next) queues.delete(key)
    })
    .catch(() => {})
  return next
}
