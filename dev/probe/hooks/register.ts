// A stand-in for the model, for end-to-end runs of project-todos with no model
// login: loaded beside the mod (--plugin-dir), it answers each turn itself.
//
// A prompt `probe-call {"add":[...]}` makes the "model" call the to-do tool
// with that JSON as its input, then answer in text. Any other prompt is
// answered in text alone. With PROBE_LOG set to a file, it writes there what
// the model would have been sent: the tool, the rules section, the context.

import type { EngineInterface, Register } from 'claude-code'

const TOOL = 'mcp__project-todos__update'
const lines: string[] = []
let prompt = ''
let serial = 0

async function log($: EngineInterface, line: string): Promise<void> {
  const path = await $.env.get('PROBE_LOG')

  if (path !== undefined && path !== '') {
    lines.push(line)
    await $.fs.write(path, `${lines.join('\n')}\n`)
  }
}

function brief(value: unknown, most = 600): string {
  return (JSON.stringify(value) ?? 'undefined').slice(0, most)
}

function scripted(text: string): Record<string, unknown> | undefined {
  const at = text.indexOf('probe-call')

  if (at < 0) {
    return undefined
  }

  try {
    return JSON.parse(text.slice(at + 'probe-call'.length)) as Record<string, unknown>
  } catch {
    return {}
  }
}

export const register: Register = on => {
  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      prompt = e.text
    }

    serial += 1

    return next(e)
  })

  on('turn.step', async function* ($, e, _next) {
    const input = e.index === 0 && e.agentId === undefined ? scripted(prompt) : undefined

    if (e.index === 0) {
      const tools = await $.tool.list()
      const composed = await $.prompt.compose({})
      const [first] = await $.session.messages({ as: 'api' })
      const context = brief(first, 400_000)
      const at = context.indexOf('projectTodos')

      await log($, `tool listed: ${tools.some(tool => tool.name === TOOL)}`)
      await log($, `sections: ${composed.sections.map(section => section.id).join(', ')}`)
      await log($, `context: ${at < 0 ? 'no projectTodos block' : context.slice(at, at + 900)}`)
    }

    if (input !== undefined) {
      const call = { name: TOOL, input }

      yield { kind: 'tool', index: 0, id: `toolu_probe_${serial}_${e.index}`, name: TOOL }
      yield { kind: 'input', index: 0, json: JSON.stringify(input) }
      yield { kind: 'stop', stopReason: 'tool_use', usage: null }

      return {
        turnId: e.turnId,
        index: e.index,
        answer: '',
        toolUses: [call],
        stopReason: 'tool_use',
        usage: null,
      }
    }

    const answer = 'Fertig.'

    yield { kind: 'text', index: 0, text: answer }
    yield { kind: 'stop', stopReason: 'end_turn', usage: null }

    return {
      turnId: e.turnId,
      index: e.index,
      answer,
      toolUses: [],
      stopReason: 'end_turn',
      usage: null,
    }
  })
}
