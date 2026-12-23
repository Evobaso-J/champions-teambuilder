// Runs jobs in forked copies of a script. The script calls `serve` when started with `--child`.
import { fork } from 'node:child_process'

/** Results come back in the order of `jobs`, whichever worker finishes first. */
export async function parallel<J, R>(script: string, args: string[], jobs: J[], workers: number): Promise<R[]> {
  const done: R[] = []
  let taken = 0
  await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, () => new Promise<void>((resolve, reject) => {
    const child = fork(script, ['--child', ...args], { execArgv: ['--import', 'jiti/register'] })
    let index = 0
    const next = () => {
      if (taken < jobs.length) {
        index = taken++
        child.send({ job: jobs[index] })
      }
      else child.disconnect()
    }
    child.on('message', (result: R) => {
      done[index] = result
      next()
    })
    child.on('error', reject)
    child.on('exit', code => (code ? reject(new Error(`worker exited with code ${code}`)) : resolve()))
    next()
  })))
  return done
}

export function serve<J, R>(run: (job: J) => R) {
  process.on('message', ({ job }: { job: J }) => process.send!(run(job)))
}
