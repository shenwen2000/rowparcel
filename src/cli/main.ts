import { run } from './index.ts'
try {
  process.exitCode = await run(process.argv.slice(2))
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error('RowParcel — ' + message.replace(/[\x00-\x1f\x7f]/g, ' '))
  process.exitCode = 2
}
