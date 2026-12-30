import type { On, PaneOpenArgs } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { Todo } from '../types'
import { homesFrom, projectInTitle, slug, withHome } from './board'
import type { Project } from './board'

const TOOL = 'mcp__project-todos__update'
const FILE = '/home/user/.claude/project-todos/todos.json'
const NOW = Date.UTC(2026, 10, 28, 9)
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const PANE = {
  plugin: 'project-todos',
  component: 'Pane',
  requestId: 'todos',
  props: {
    title: 'ToDos',
    isFocused: false,
    bodyColumns: 48,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const START = { cwd: '/home/user', surface: null, isInteractive: true } as const

const COMPOSE = {
  model: 'm',
  promptModel: 'm',
  surfaces: [],
  outputStyle: null,
  traits: [],
} as const

// `/todos <args>` as the person types it.
function typed(args: string) {
  return {
    command: 'todos',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 80 },
  } as const
}

type Drawing = {
  findAll: (query: {
    type: string
  }) => Promise<{ text: string; key: string | undefined; props: Record<string, unknown> }[]>
}

// The titles of the open rows a drawing shows, top to bottom.
async function titles(ui: Drawing): Promise<string[]> {
  const texts = await ui.findAll({ type: 'Text' })

  return texts.filter(text => text.props.weight === 'medium').map(text => text.text)
}

// The titles of the archive rows a drawing shows, top to bottom.
async function archived(ui: Drawing): Promise<string[]> {
  const texts = await ui.findAll({ type: 'Text' })

  return texts
    .filter(text => text.props.dimColor === true && text.props.size === undefined)
    .map(text => text.text)
}

// Stands for the engine and the machine beneath the mod: a file system in
// memory, a clock the test moves, and a record of what the mod showed.
function world(
  on: On,
  {
    surfaces = ['desktop'],
    isPlaced = true,
    store = {},
  }: {
    surfaces?: readonly string[]
    isPlaced?: boolean
    store?: Readonly<Record<string, unknown>>
  } = {},
) {
  const clock = mock.clock(on, { now: NOW })
  // The plugin's own store, in memory, each key with its version.
  const stored = new Map<string, { value: unknown; version: number }>(
    Object.entries(store).map(([key, value]) => [key, { value, version: 1 }]),
  )

  on('store.get', (_, e) => {
    const held = stored.get(e.key)

    return e.isVersioned === true
      ? { value: held?.value, version: held?.version ?? 0 }
      : { value: held?.value }
  })
  on('store.set', (_, e) => {
    const version = stored.get(e.key)?.version ?? 0

    if (e.ifVersion !== undefined && e.ifVersion !== version) {
      return { value: { isSet: false, version } }
    }

    stored.set(e.key, { value: JSON.parse(JSON.stringify(e.value)) as unknown, version: version + 1 })

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: version + 1 } }
  })
  const files = new Map<string, { text: string; mtimeMs: number }>()
  const toasts: string[] = []
  const opened: PaneOpenArgs[] = []
  const ran: (readonly string[])[] = []
  const fills: { text: string; mode: string | undefined }[] = []
  // What the person has typed in the prompt box, and whether it takes text.
  const box = { draft: '', isRefusing: false }
  // The version the mod's folder holds, and how often the session reloaded.
  const disk = { version: '1.0.0', reloads: 0 }
  // The machine and session the mod runs in: the transcript's path, the
  // session's id, and whether OmniFocus answers its links.
  const machine = { transcript: '', session: 'sess-1', isOmniFocusDown: false }
  let writes = 0
  // What another session writes right after the mod's next write, once.
  let intruder: string | undefined

  const put = (path: string, text: string): void => {
    writes += 1
    files.set(path, { text, mtimeMs: clock.now() + writes })
  }

  mock.env(on, { HOME: '/home/user' })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  on('session.cwd', () => ({ value: '/home/user' }))
  on('session.surfaces', () => ({ value: surfaces as readonly 'desktop'[] }))
  on('session.info', () => ({ value: { transcriptPath: machine.transcript, platform: 'macos' } }))
  on('session.id', () => ({ value: machine.session }))
  on('classic.SessionStart', () => ({}))
  on('classic.UserPromptSubmit', () => ({}))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('command.register', () => ({ value: { command: 'todos' } }))
  on('prompt.context', (_, e) => ({ blocks: e.blocks }))
  on('prompt.compose', () => ({
    sections: [{ id: 'intro', text: 'You are Claude.', scope: 'shared' }],
  }))
  on('prompt.read', () => ({ value: { text: box.draft, cursor: box.draft.length } }))
  on('prompt.fill', (_, e) => {
    fills.push({ text: e.text, mode: e.mode })

    return { isFilled: !box.isRefusing }
  })
  on('ui.log', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    opened.push(e)

    return { value: isPlaced ? { isPlaced } : { isPlaced, reason: 'no-surface' } }
  })
  on('ui.close', (_, e) => {
    const at = opened.findIndex(pane => pane.id === e.id)

    if (at >= 0) {
      opened.splice(at, 1)
    }

    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: opened.map(pane => ({
      id: pane.id,
      title: pane.title ?? pane.id,
      isShown: isPlaced,
      isFocused: false,
      isPlaced,
    })),
  }))
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.read', (_, e) => ({
    value: e.path.endsWith('/.claude-plugin/plugin.json')
      ? JSON.stringify({ name: 'project-todos', version: disk.version })
      : (files.get(e.path)?.text ?? ''),
  }))
  on('command.run', { command: 'reload-plugins' }, () => {
    disk.reloads += 1

    return { text: 'Reloaded: 1 plugin' }
  })
  on('fs.write', (_, e) => {
    put(e.path, intruder ?? e.text)
    intruder = undefined

    return { value: undefined }
  })
  on('fs.stat', (_, e) => ({
    value: {
      kind: e.path.endsWith('/') ? 'dir' : 'file',
      size: files.get(e.path)?.text.length ?? 0,
      mtimeMs: files.get(e.path)?.mtimeMs ?? 0,
      isLink: false,
    },
  }))
  on('process.run', (_, e) => {
    ran.push(e.argv)

    const isRefused = machine.isOmniFocusDown && e.argv.some(word => word.startsWith('omnifocus:'))

    return {
      value: {
        exitCode: isRefused ? 1 : 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  const todos = (): Todo[] =>
    (JSON.parse(files.get(FILE)?.text ?? '{"todos":[]}') as { todos: Todo[] }).todos
  const idOf = (title: string): string =>
    todos().find(todo => todo.title === title)?.id ?? `no to-do titled ${title}`

  return {
    clock,
    stored,
    files,
    toasts,
    opened,
    ran,
    fills,
    box,
    disk,
    machine,
    put,
    todos,
    idOf,
    intrude: (text: string): void => {
      intruder = text
    },
  }
}

test('with auto_open capture, a to-do Claude adds is stored, reported, announced and drawn on every surface', { options: { auto_open: 'capture' } }, async ($, on) => {
  const { clock, toasts, opened, todos } = world(on)

  await $.session.start(START)

  const { result } = await $.tool.call({
    tool: TOOL,
    add: [
      {
        project: 'Portal',
        title: 'Cronjob anlegen',
        description: 'Im Hosting-Panel alle 15 Minuten cron.php aufrufen.',
        link: 'portal/cron.php:12',
      },
    ],
  })

  await clock.settle()

  const [todo] = todos()

  expect(todos()).toHaveLength(1)
  expect(todo).toMatchObject({
    project: 'Portal',
    title: 'Cronjob anlegen',
    description: 'Im Hosting-Panel alle 15 Minuten cron.php aufrufen.',
    link: '/home/user/portal/cron.php',
    isFlagged: false,
    createdAt: NOW,
    doneAt: null,
    addedBy: 'claude',
  })
  expect(String(result)).toContain(`Added: [${todo?.id}] "Cronjob anlegen" (Portal).`)
  expect(String(result)).toContain('Now open in Portal (1 open)')
  expect(toasts).toEqual(['Neu in Portal: Cronjob anlegen'])
  expect(opened).toEqual([{ id: 'todos', title: 'ToDos', placement: 'widget' }])

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await titles(ui)).toEqual(['Cronjob anlegen'])
    // The control that checks off is a box to tick, whatever a surface draws of a Button.
    expect(await ui.find({ key: `done:${todo?.id}` })).toMatchObject({
      type: 'Button',
      text: '☐',
      props: { label: '☐' },
    })
    expect(
      await ui.find({ type: 'Text', text: 'Im Hosting-Panel alle 15 Minuten cron.php aufrufen.' }),
    ).toBeDefined()
    expect((await ui.find({ key: `link:${todo?.id}` }))?.text).toBe('↗ portal/cron.php')
    expect((await ui.find({ key: 'tab:archive' }))?.text).toBe('Archiv 0')
    await ui.unmount()
  }
})

test('the widget shows the count and the first titles', async ($, on) => {
  world(on)
  await $.session.start(START)
  await $.tool.call({
    tool: TOOL,
    add: [
      { project: 'App', title: 'App veröffentlichen' },
      { project: 'App', title: 'Changelog ergänzen' },
    ],
  })

  const ui = await $.ui.mount({
    ...PANE,
    props: { ...PANE.props, placement: 'widget', anchoredEdges: ['bottom', 'right'] },
    surface: 'desktop',
  })

  expect((await ui.find({ type: 'Text', text: 'ToDos' }))?.text).toBe('ToDos · App')
  expect(await ui.find({ type: 'Text', text: '2 offen' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'App veröffentlichen' })).toBeDefined()
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test('a title that is already open in its project is not added twice', async ($, on) => {
  const { todos } = world(on)

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'Mein Shop', title: 'Zahlungsart einrichten' }] })

  const { result } = await $.tool.call({
    tool: TOOL,
    add: [
      {
        project: 'mein-shop',
        title: 'Zahlungsart einrichten!',
        description: 'Die beiden Upload-Adressen eintragen.',
      },
      { project: 'MEIN SHOP', title: 'Wochenbericht prüfen' },
    ],
  })

  expect(todos().map(todo => [todo.project, todo.title])).toEqual([
    ['Mein Shop', 'Zahlungsart einrichten'],
    ['Mein Shop', 'Wochenbericht prüfen'],
  ])
  // The listed one takes the description it lacked.
  expect(todos()[0]?.description).toBe('Die beiden Upload-Adressen eintragen.')
  expect(String(result)).toContain('Already open, not added again')
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`checked off to-dos leave the list and come back from the archive, newest first (${surface})`, async ($, on) => {
    const { clock, todos, idOf } = world(on)

    await $.session.start(START)

    for (const title of ['A', 'B', 'C']) {
      await $.tool.call({ tool: TOOL, add: [{ project: 'Hausbau', title }] })
      await clock.advance(1000)
    }

    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await titles(ui)).toEqual(['C', 'B', 'A'])

    await ui.press({ key: `done:${idOf('A')}` })
    await clock.advance(1000)
    await ui.press({ key: `done:${idOf('C')}` })

    expect(await titles(ui)).toEqual(['B'])
    expect((await ui.find({ key: 'tab:archive' }))?.text).toBe('Archiv 2')
    expect(todos().find(todo => todo.title === 'C')).toMatchObject({
      doneAt: NOW + 4000,
      doneBy: 'user',
    })

    await ui.press({ key: 'tab:archive' })

    expect(await archived(ui)).toEqual(['C', 'A'])
    expect(await titles(ui)).toEqual([])

    await clock.advance(1000)
    await ui.press({ key: `undo:${idOf('A')}` })

    expect(await archived(ui)).toEqual(['C'])
    expect(todos().find(todo => todo.title === 'A')).toMatchObject({
      doneAt: null,
      doneBy: null,
    })

    await ui.press({ key: 'tab:open' })

    // The one reactivated is the newest again.
    expect(await titles(ui)).toEqual(['A', 'B'])
    await ui.unmount()
  })
}

test('a flagged to-do leads its list, and leads every project under "Markiert"', async ($, on) => {
  const { clock, todos, idOf } = world(on)

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Alt' }] })
  await clock.advance(1000)
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Neu' }] })
  await clock.advance(1000)
  await $.tool.call({ tool: TOOL, add: [{ project: 'Verein', title: 'Katalog freigeben' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // The pane follows the project Claude last wrote to.
  expect(await titles(ui)).toEqual(['Katalog freigeben'])

  await ui.select({ key: 'project', value: 'app' })

  expect(await titles(ui)).toEqual(['Neu', 'Alt'])

  await ui.press({ key: `flag:${idOf('Alt')}` })

  expect(todos().find(todo => todo.title === 'Alt')?.isFlagged).toBe(true)
  expect(await titles(ui)).toEqual(['Alt', 'Neu'])
  expect((await ui.find({ key: `flag:${idOf('Alt')}` }))?.text).toBe('⚑')

  await ui.select({ key: 'project', value: '*' })

  expect(await titles(ui)).toEqual(['Alt', 'Katalog freigeben', 'Neu'])
  expect(await ui.find({ type: 'Text', text: 'Markiert · 1' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Verein · 1' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'App · 1' })).toBeDefined()

  await ui.press({ key: `flag:${idOf('Alt')}` })

  expect(todos().find(todo => todo.title === 'Alt')?.isFlagged).toBe(false)
  expect(await ui.find({ type: 'Text', text: 'Markiert' })).toBeUndefined()
  await ui.unmount()
})

test('a project the person picked stays in view when Claude writes to another', async ($, on) => {
  world(on)
  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Eins' }] })
  await $.tool.call({ tool: TOOL, add: [{ project: 'Verein', title: 'Zwei' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.select({ key: 'project', value: 'app' })
  await $.tool.call({ tool: TOOL, add: [{ project: 'Verein', title: 'Drei' }] })

  expect(await titles(ui)).toEqual(['Eins'])
  expect((await ui.find({ key: 'project' }))?.props.value).toBe('app')
  await ui.unmount()
})

test('Claude checks off by id, and is told what it named wrongly', async ($, on) => {
  const { clock, toasts, todos, idOf } = world(on)

  await $.session.start(START)
  await $.tool.call({
    tool: TOOL,
    add: [
      { project: 'Portal', title: 'Suchkonsole einrichten' },
      { project: 'Portal', title: 'Lücke schließen' },
    ],
  })
  await clock.advance(60_000)

  const { result } = await $.tool.call({
    tool: TOOL,
    done: [`[${idOf('Suchkonsole einrichten')}]`, 'zzzzz'],
  })

  expect(todos().find(todo => todo.title === 'Suchkonsole einrichten')).toMatchObject({
    doneAt: NOW + 60_000,
    doneBy: 'claude',
  })
  expect(String(result)).toContain('Checked off: ')
  expect(String(result)).toContain('Not on the list: "zzzzz"')
  expect(String(result)).toContain(`[${idOf('Lücke schließen')}] Lücke schließen`)
  expect(toasts.at(-1)).toBe('Erledigt: Suchkonsole einrichten')

  await clock.advance(1000)

  const again = await $.tool.call({ tool: TOOL, done: [idOf('Suchkonsole einrichten')] })

  expect(String(again.result)).toContain('Left as they were (checked off before')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'tab:archive' })

  expect(await ui.find({ type: 'Text', text: 'von Claude abgehakt' })).toBeDefined()
  await ui.unmount()
})

test('with neither add nor done the tool reads the list', async ($, on) => {
  const { idOf } = world(on)

  await $.session.start(START)

  expect(String((await $.tool.call({ tool: TOOL })).result)).toBe(
    'Nothing is open on the to-do list or the roadmap.',
  )

  await $.tool.call({
    tool: TOOL,
    add: [
      { project: 'App', title: 'Eins' },
      { project: 'Verein', title: 'Zwei' },
    ],
  })

  const every = String((await $.tool.call({ tool: TOOL })).result)
  const one = String((await $.tool.call({ tool: TOOL, project: 'verein' })).result)

  expect(every).toContain(`App (1 open): [${idOf('Eins')}] Eins`)
  expect(every).toContain(`Verein (1 open): [${idOf('Zwei')}] Zwei`)
  expect(one).toBe(`Verein (1 open): [${idOf('Zwei')}] Zwei`)
})

test('a new conversation is told what is open, and the rules ride with the tool', async ($, on) => {
  const { idOf } = world(on)

  await $.session.start(START)

  // An empty list says nothing.
  expect((await $.prompt.context({ blocks: [] })).blocks).toEqual([])

  await $.tool.call({ tool: TOOL, add: [{ project: 'Portal', title: 'Suchkonsole einrichten' }] })
  await $.tool.call({ tool: TOOL, add: [{ project: 'Garten', title: 'Parser testen' }] })
  await $.tool.call({ tool: TOOL, done: [idOf('Parser testen')] })

  const { blocks } = await $.prompt.context({ blocks: [{ name: 'currentDate', text: 'today' }] })
  const block = blocks.at(-1)

  expect(blocks).toHaveLength(2)
  expect(block?.name).toBe('projectTodos')
  expect(block?.text).toContain(`Portal (1 open): [${idOf('Suchkonsole einrichten')}] Suchkonsole einrichten`)
  expect(block?.text).toContain('Projects on the list with nothing open: Garten.')

  const offered = await $.prompt.compose({ ...COMPOSE, tools: ['Bash', TOOL] })
  const withheld = await $.prompt.compose({ ...COMPOSE, tools: ['Bash'] })

  expect(offered.sections.map(section => section.id)).toEqual(['intro', 'project-todos:rules'])
  expect(offered.sections.at(-1)?.scope).toBe('session')
  expect(withheld.sections.map(section => section.id)).toEqual(['intro'])
})

test('a subagent is not offered the tool', async $ => {
  const provider = { plugin: 'project-todos', tier: 'user' } as const

  expect(await $.tool.offer({ tool: TOOL, provider, for: 'list' })).toEqual({ isOffered: true })
  expect(await $.tool.offer({ tool: TOOL, provider, for: 'list', agentId: 'a1' })).toEqual({
    isOffered: false,
  })
})

test('/todos opens the pane, and with words adds a to-do by hand', async ($, on) => {
  const { opened, todos } = world(on)

  await $.session.start(START)

  expect(await $.command.run(typed(''))).toEqual({
    text: 'ToDo-Liste geöffnet.',
    isTextDisplayOnly: true,
  })
  expect(opened).toEqual([{ id: 'todos', title: 'ToDos', focus: true }])

  // No project yet: it lands on the loose pile.
  const loose = await $.command.run(typed('Steuerberater anrufen'))

  expect(loose.text).toBe('Angelegt in Allgemein: Steuerberater anrufen\nToDo-Liste geöffnet.')

  await $.tool.call({ tool: TOOL, add: [{ project: 'Team Planer', title: 'Eins' }] })

  // A project on the list is named before a colon; any other colon is the title's.
  await $.command.run(typed('team-planer: Kalender prüfen'))
  await $.command.run(typed('Wichtig: Miete überweisen'))

  expect(todos().map(todo => [todo.project, todo.title, todo.addedBy])).toEqual([
    ['Allgemein', 'Steuerberater anrufen', 'user'],
    ['Team Planer', 'Eins', 'claude'],
    ['Team Planer', 'Kalender prüfen', 'user'],
    ['Team Planer', 'Wichtig: Miete überweisen', 'user'],
  ])
})

test('/todos prints the list where no surface draws the pane', async ($, on) => {
  world(on, { isPlaced: false })
  await $.session.start(START)
  await $.tool.call({
    tool: TOOL,
    add: [
      { project: 'App', title: 'Eins' },
      { project: 'App', title: 'Zwei' },
    ],
  })

  const { text } = await $.command.run(typed(''))

  expect(text).toBe('App (2)\n  ☐ Eins\n  ☐ Zwei')
})

test('a to-do typed into the pane goes to the project in view', async ($, on) => {
  const { clock, todos } = world(on)

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'Hausbau', title: 'Angebot schicken' }] })

  for (const surface of ['terminal', 'desktop'] as const) {
    await clock.advance(1000)

    const ui = await $.ui.mount({ ...PANE, surface })
    const field = await ui.find({ type: 'Input' })

    expect(field?.props.placeholder).toBe('Neues ToDo in Hausbau')

    await ui.input({ key: field?.key ?? '', text: `Fragen an den Kunden (${surface})` })

    expect((await titles(ui))[0]).toBe(`Fragen an den Kunden (${surface})`)
    // A new field, so what was typed is gone from it.
    expect((await ui.find({ type: 'Input' }))?.key).not.toBe(field?.key)
    await ui.unmount()
  }

  expect(todos().filter(todo => todo.addedBy === 'user')).toHaveLength(2)
  expect(todos().every(todo => todo.project === 'Hausbau')).toBe(true)
})

test('an open pane shows what another session wrote', async ($, on) => {
  const { clock, files, put } = world(on)

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Meins' }] })
  await $.command.run(typed(''))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const theirs = JSON.parse(files.get(FILE)?.text ?? '') as { todos: Todo[] }
  const [mine] = theirs.todos

  if (mine !== undefined) {
    theirs.todos.push({ ...mine, id: 'other', title: 'Aus der anderen Session', openedAt: NOW + 1 })
  }

  await clock.advance(1000)
  put(FILE, JSON.stringify(theirs))

  expect(await titles(ui)).toEqual(['Meins'])

  await clock.advance(5000)

  expect(await titles(ui)).toEqual(['Aus der anderen Session', 'Meins'])
  await ui.unmount()
})

test('a write another session overwrote is made again, and nothing is lost', async ($, on) => {
  const { todos, intrude } = world(on)

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Vorher' }] })

  const [before] = todos()

  // The other session read the same file and writes its own list over ours.
  intrude(
    JSON.stringify({
      v: 1,
      todos: [before, { ...before, id: 'other', title: 'Von nebenan' }],
    }),
  )

  const { result } = await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Meins' }] })

  expect(todos().map(todo => todo.title)).toEqual(['Vorher', 'Von nebenan', 'Meins'])
  expect(String(result)).toContain('Added: ')
})

test('a file that is no JSON is left as it is', async ($, on) => {
  const { clock, files, put } = world(on)

  put(FILE, '{ "todos": [')

  // The mod looks a second time after a moment: the clock has to move for it.
  const started = $.session.start(START)

  await clock.advance(200)
  await started

  const call = $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Eins' }] })

  await clock.advance(200)

  expect((await call).deny).toContain('is not readable as JSON')
  expect(files.get(FILE)?.text).toBe('{ "todos": [')

  const run = $.command.run(typed(''))

  await clock.advance(200)

  expect((await run).text).toContain('is not readable as JSON')
})

test('a link opens a page, shows a document, and only reveals any other file', async ($, on) => {
  const { ran, put, idOf } = world(on)

  put('/home/user/hausbau/Notizen.md', '# Notizen')
  put('/home/user/portal/deploy.sh', '#!/bin/sh')
  await $.session.start(START)
  await $.tool.call({
    tool: TOOL,
    add: [
      { project: 'Demo', title: 'Seite', link: 'https://hosting.example.com/cronjobs?x=1' },
      { project: 'Demo', title: 'Dokument', link: '~/hausbau/Notizen.md' },
      { project: 'Demo', title: 'Skript', link: '[deploy](file:///home/user/portal/deploy.sh)' },
      { project: 'Demo', title: 'Fehlt', link: '/home/user/nichts.txt' },
      { project: 'Demo', title: 'Unverschlüsselt', link: 'http://localhost:8080/admin' },
      { project: 'Demo', title: 'Anderes', link: 'mailto:kunde@example.com' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const page = await ui.find({ type: 'Link' })

  expect(page?.props.href).toBe('https://hosting.example.com/cronjobs?x=1')
  expect(page?.text).toBe('↗ hosting.example.com/cronjobs')
  // Words that are no path and no page are shown, and never opened.
  expect(await ui.find({ key: `link:${idOf('Anderes')}` })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'mailto:kunde@example.com' })).toBeDefined()

  await ui.press({ key: `link:${idOf('Dokument')}` })
  await ui.press({ key: `link:${idOf('Skript')}` })
  await ui.press({ key: `link:${idOf('Fehlt')}` })
  await ui.press({ key: `link:${idOf('Unverschlüsselt')}` })

  expect(ran).toEqual([
    ['open', '/home/user/hausbau/Notizen.md'],
    ['open', '-R', '/home/user/portal/deploy.sh'],
    ['open', 'http://localhost:8080/admin'],
  ])
  await ui.unmount()
})

test('a to-do goes into the chat as a task, after what is typed there', async ($, on) => {
  const { fills, box, toasts, idOf } = world(on)

  await $.session.start(START)
  await $.tool.call({
    tool: TOOL,
    add: [
      {
        project: 'Portal',
        title: 'Cronjob anlegen',
        description: 'Im Hosting-Panel alle 15 Minuten cron.php aufrufen.',
        link: 'https://hosting.example.com/',
      },
      { project: 'Portal', title: 'Nur ein Titel' },
    ],
  })

  const task = `Löse folgenden Task: Cronjob anlegen
Im Hosting-Panel alle 15 Minuten cron.php aufrufen.
Link: https://hosting.example.com/
Projekt: Portal · ToDo [${idOf('Cronjob anlegen')}]`

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ key: `chat:${idOf('Cronjob anlegen')}` }))?.text).toBe('In den Chat')

    await ui.press({ key: `chat:${idOf('Cronjob anlegen')}` })
    await ui.unmount()
  }

  expect(fills).toEqual(SURFACES.map(() => ({ text: task, mode: 'append' })))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // A draft stays, and the task starts on a line of its own.
  box.draft = 'Kurz vorweg:'
  await ui.press({ key: `chat:${idOf('Nur ein Titel')}` })

  expect(fills.at(-1)).toEqual({
    text: `\n\nLöse folgenden Task: Nur ein Titel\nProjekt: Portal · ToDo [${idOf('Nur ein Titel')}]`,
    mode: 'append',
  })

  // A box that takes nothing: the person is told. (Why, only the engine says:
  // a cause a hook names itself is stripped on the way up.)
  box.isRefusing = true
  await ui.press({ key: `chat:${idOf('Nur ein Titel')}` })

  expect(toasts.at(-1)).toBe('Der Text ließ sich nicht ins Eingabefeld legen.')
  await ui.unmount()
})

test('a session on an older copy of the mod says so in its pane', async ($, on) => {
  const { clock, disk } = world(on)

  await $.session.start(START)
  await $.command.run(typed(''))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ type: 'Text', text: 'Neue Fassung' })).toBeUndefined()

  // The folder gets a newer version while the session runs on.
  disk.version = '1.1.0'
  await clock.advance(5000)

  expect((await ui.find({ type: 'Text', text: 'Neue Fassung' }))?.text).toBe(
    'Neue Fassung 1.1.0 liegt bereit. /reload-plugins lädt sie in dieser Session.',
  )
  // The mod runs no command by itself.
  expect(disk.reloads).toBe(0)

  // Loaded again, the session is on the folder's version, and the note goes.
  await $.session.start(START)

  expect(await ui.find({ type: 'Text', text: 'Neue Fassung' })).toBeUndefined()
  await ui.unmount()
})

test('with auto_open never, a capture opens nothing', { options: { auto_open: 'never' } }, async ($, on) => {
  const { clock, opened, toasts } = world(on)

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Eins' }] })
  await clock.settle()

  expect(opened).toEqual([])
  expect(toasts).toEqual(['Neu in App: Eins'])
})

test('with auto_open capture, a capture opens no pane by itself where there is no widget', { options: { auto_open: 'capture' } }, async ($, on) => {
  const { clock, opened } = world(on, { surfaces: ['terminal'] })

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Eins' }] })
  await clock.settle()

  expect(opened).toEqual([])
})

test('with auto_open start, the widget opens once the desktop attaches', { options: { auto_open: 'start' } }, async ($, on) => {
  const { clock, opened, put } = world(on)

  put(
    FILE,
    JSON.stringify({
      v: 1,
      todos: [{ id: 'abcde', project: 'App', title: 'Eins', createdAt: NOW, doneAt: null }],
    }),
  )
  await $.session.start(START)
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await clock.settle()

  expect(opened).toEqual([{ id: 'todos', title: 'ToDos', placement: 'widget' }])
})

// Lets the mod's timers run until its hand-over to OmniFocus is through.
async function drain(clock: { advance: (ms: number) => Promise<void> }): Promise<void> {
  for (let step = 0; step < 16; step += 1) {
    await clock.advance(1000)
  }
}

type Asked = { kind: string; params: Record<string, string> }

// The omnifocus: links the mod opened, read back into their parts.
function links(ran: readonly (readonly string[])[]): Asked[] {
  return ran
    .filter(argv => argv.some(word => word.startsWith('omnifocus:')))
    .map(argv => {
      const url = argv[argv.length - 1] ?? ''
      const [head = '', query = ''] = url.split('?')
      const params: Record<string, string> = {}

      for (const pair of query.split('&')) {
        const [key = '', value = ''] = pair.split('=')

        params[key] = decodeURIComponent(value)
      }

      return { kind: head.replace('omnifocus:///', ''), params }
    })
}

test('ideas go on the roadmap, and → Task turns one into a milestone', async ($, on) => {
  const { clock, toasts, todos, idOf, fills } = world(on)

  await $.session.start(START)

  const { result } = await $.tool.call({
    tool: TOOL,
    ideas: [
      {
        project: 'Portal',
        title: 'Dunkles Design',
        description: 'Eine dunkle Variante der Startseite.',
      },
    ],
  })
  const id = idOf('Dunkles Design')

  expect(todos()).toMatchObject([{ kind: 'idea', title: 'Dunkles Design', isMilestone: false }])
  expect(String(result)).toContain(`Added to the roadmap: [${id}] "Dunkles Design" (Portal).`)
  expect(toasts).toEqual(['Neue Idee in Portal: Dunkles Design'])

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    // The list of to-dos stays empty: an idea is no to-do.
    expect(await titles(ui)).toEqual([])
    expect((await ui.find({ key: 'tab:roadmap' }))?.text).toBe('Roadmap 1')

    await ui.press({ key: 'tab:roadmap' })

    expect(await titles(ui)).toEqual(['Dunkles Design'])
    expect((await ui.find({ key: `task:${id}` }))?.text).toBe('→ Task')

    await ui.press({ key: `chat:${id}` })
    await ui.press({ key: 'tab:open' })
    await ui.unmount()
  }

  expect(fills.at(-1)?.text).toBe(
    `Löse folgenden Task: Dunkles Design\nEine dunkle Variante der Startseite.\nProjekt: Portal · Roadmap [${id}]`,
  )

  await clock.advance(1000)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'tab:roadmap' })
  await ui.press({ key: `task:${id}` })

  expect(todos()).toMatchObject([{ kind: 'todo', isMilestone: true, openedAt: NOW + 1000 }])
  expect(toasts.at(-1)).toBe('Milestone: Dunkles Design')
  expect(await titles(ui)).toEqual([])

  await ui.press({ key: 'tab:open' })

  expect(await titles(ui)).toEqual(['Dunkles Design'])
  expect(await ui.find({ type: 'Text', text: '◆ milestone' })).toBeDefined()

  await ui.press({ key: `chat:${id}` })

  expect(fills.at(-1)?.text).toContain(`Projekt: Portal · ToDo [${id}] · milestone`)

  await ui.press({ key: `done:${id}` })
  await ui.press({ key: 'tab:archive' })

  expect(await archived(ui)).toEqual(['Dunkles Design'])
  expect(await ui.find({ type: 'Text', text: /milestone/ })).toBeDefined()
  await ui.unmount()
})

test('Claude promotes ideas, drops them, and is told what was left alone', async ($, on) => {
  const { clock, todos, idOf } = world(on)

  await $.session.start(START)
  await $.tool.call({
    tool: TOOL,
    ideas: [
      { project: 'App', title: 'Export als PDF' },
      { project: 'App', title: 'Teilen-Link' },
    ],
  })

  const { result } = await $.tool.call({
    tool: TOOL,
    promote: [idOf('Export als PDF')],
    done: [idOf('Teilen-Link')],
  })

  expect(todos().find(todo => todo.title === 'Export als PDF')).toMatchObject({
    kind: 'todo',
    isMilestone: true,
  })
  expect(todos().find(todo => todo.title === 'Teilen-Link')).toMatchObject({
    kind: 'idea',
    doneBy: 'claude',
  })
  expect(String(result)).toContain(
    `Now to-dos marked as milestones: [${idOf('Export als PDF')}] "Export als PDF" (App).`,
  )

  await clock.advance(1000)

  const again = await $.tool.call({ tool: TOOL, promote: [idOf('Export als PDF')] })

  expect(String(again.result)).toContain('Left as they were')
})

test('a new conversation hears of the roadmap too, and an idea is not doubled', async ($, on) => {
  const { idOf, todos } = world(on)

  await $.session.start(START)
  await $.tool.call({
    tool: TOOL,
    add: [{ project: 'App', title: 'Release bauen' }],
    ideas: [{ project: 'App', title: 'Export als PDF' }],
  })

  const { blocks } = await $.prompt.context({ blocks: [] })
  const text = blocks[0]?.text ?? ''

  expect(text).toContain(`Open to-dos:\nApp (1 open): [${idOf('Release bauen')}] Release bauen`)
  expect(text).toContain(
    `Roadmap ideas, not decided yet:\nApp (1 on the roadmap): [${idOf('Export als PDF')}] Export als PDF`,
  )

  const { result } = await $.tool.call({ tool: TOOL, ideas: [{ project: 'app', title: 'Export als PDF!' }] })

  expect(String(result)).toContain('Already open, not added again')
  expect(todos()).toHaveLength(2)
})

test('/todos idee adds an idea to the roadmap', async ($, on) => {
  const { todos } = world(on)

  await $.session.start(START)
  await $.tool.call({ tool: TOOL, add: [{ project: 'Mein Shop', title: 'Eins' }] })

  const { text } = await $.command.run(typed('idee Mein Shop: Gutscheine'))

  expect(text).toBe('Idee in der Roadmap in Mein Shop: Gutscheine\nToDo-Liste geöffnet.')
  expect(todos().at(-1)).toMatchObject({ kind: 'idea', project: 'Mein Shop', title: 'Gutscheine', addedBy: 'user' })
})

test('a capture records the chat it came from, by its latest title', async ($, on) => {
  const { todos, machine, put } = world(on)

  await $.session.start(START)
  await $.classic.UserPromptSubmit({ prompt: 'los', session_title: 'Shop-Relaunch planen' })
  await $.tool.call({ tool: TOOL, add: [{ project: 'Mein Shop', title: 'Eins' }] })

  expect(todos()[0]).toMatchObject({ chat: 'Shop-Relaunch planen', session: 'sess-1' })

  // The transcript has the title as it stands, a rename included.
  machine.transcript = '/home/user/.claude/projects/home/sess-1.jsonl'
  put(
    machine.transcript,
    [
      JSON.stringify({ type: 'custom-title', customTitle: 'Erster Titel' }),
      JSON.stringify({ type: 'user', message: { content: 'x' } }),
      JSON.stringify({ type: 'custom-title', customTitle: 'Shop: Zahlungsarten' }),
      '',
    ].join('\n'),
  )
  await $.tool.call({ tool: TOOL, add: [{ project: 'Mein Shop', title: 'Zwei' }] })

  expect(todos()[1]?.chat).toBe('Shop: Zahlungsarten')
})

test('with OmniFocus on, each new to-do goes to its chat\'s project in the folder', async ($, on) => {
  const { clock, ran, todos, idOf } = world(on)

  await $.session.start(START)

  expect((await $.command.run(typed('omnifocus'))).text).toContain('OmniFocus ist aus')
  expect((await $.command.run(typed('omnifocus an'))).text).toContain(
    'OmniFocus ist an: neue ToDos gehen im Ordner „Claude“ in ein Projekt je Chat.',
  )

  await $.classic.UserPromptSubmit({ prompt: 'los', session_title: 'Shop: Relaunch' })
  await $.tool.call({
    tool: TOOL,
    add: [{ project: 'Mein Shop', title: 'Zahlungsart einrichten', description: 'PayPal und Karte.' }],
  })
  await drain(clock)

  const id = idOf('Zahlungsart einrichten')

  expect(links(ran)).toEqual([
    {
      kind: 'paste',
      params: { target: '/folder/Claude', content: 'Shop – Relaunch: @parallel(true) @autodone(false)\n' },
    },
    {
      kind: 'add',
      params: {
        name: 'Zahlungsart einrichten',
        note: `PayPal und Karte.\nClaude: Shop: Relaunch · Mein Shop · ToDo [${id}]`,
        project: 'Shop – Relaunch',
        autosave: 'true',
        'reveal-new-item': 'false',
      },
    },
  ])
  // OmniFocus 4 by name, in the background.
  expect(ran.map(argv => argv.slice(0, 4).join(' '))).toEqual([
    'open -g -b com.omnigroup.OmniFocus4',
    'open -g -b com.omnigroup.OmniFocus4',
  ])
  expect(todos()[0]?.sentAt).toBeGreaterThan(NOW)

  // The next one of the chat goes to the project made before; a milestone
  // carries its tag.
  await $.tool.call({ tool: TOOL, ideas: [{ project: 'Mein Shop', title: 'Gutscheine' }] })
  await $.tool.call({ tool: TOOL, promote: [idOf('Gutscheine')] })
  await drain(clock)

  expect(links(ran).map(asked => [asked.kind, asked.params.project ?? '', asked.params.context ?? ''])).toEqual([
    ['paste', '', ''],
    ['add', 'Shop – Relaunch', ''],
    ['add', 'Shop – Relaunch', 'milestone'],
  ])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ type: 'Text', text: 'OmniFocus an · Ordner Claude' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'in OmniFocus' })).toBeDefined()

  // Switched off from the pane, nothing more goes.
  await ui.press({ key: 'omnifocus' })
  await ui.unmount()
  await $.tool.call({ tool: TOOL, add: [{ project: 'Mein Shop', title: 'Drei' }] })
  await drain(clock)

  expect(links(ran)).toHaveLength(3)
})

test('/todos omnifocus nachsenden hands over the to-dos from before, a project each', async ($, on) => {
  const { clock, ran, put, todos } = world(on)

  put(
    FILE,
    JSON.stringify({
      v: 1,
      todos: [
        { id: 'aaaaa', project: 'Mein Shop', title: 'Alt eins', createdAt: NOW - 5000, doneAt: null },
        { id: 'bbbbb', project: 'Mein Shop', title: 'Alt zwei', createdAt: NOW - 4000, doneAt: null },
        { id: 'ccccc', project: 'Garten', title: 'Alt drei', createdAt: NOW - 3000, doneAt: null },
        { id: 'ddddd', project: 'Garten', title: 'Erledigt', createdAt: NOW - 3000, doneAt: NOW - 1000 },
        { id: 'eeeee', kind: 'idea', project: 'Garten', title: 'Idee', createdAt: NOW - 3000, doneAt: null },
      ],
    }),
  )
  await $.session.start(START)
  await $.command.run(typed('omnifocus an'))
  await drain(clock)

  // Switched on, only what opens from now on goes by itself.
  expect(links(ran)).toEqual([])
  expect((await $.command.run(typed('omnifocus'))).text).toContain('3 noch nicht (/todos omnifocus nachsenden)')
  expect((await $.command.run(typed('omnifocus nachsenden'))).text).toBe('3 ToDos gehen jetzt nach OmniFocus.')

  await drain(clock)

  expect(links(ran).map(asked => [asked.kind, asked.params.project ?? asked.params.content ?? ''])).toEqual([
    ['paste', 'Mein Shop: @parallel(true) @autodone(false)\n'],
    ['add', 'Mein Shop'],
    ['add', 'Mein Shop'],
    ['paste', 'Garten: @parallel(true) @autodone(false)\n'],
    ['add', 'Garten'],
  ])
  expect(todos().filter(todo => todo.sentAt !== null).map(todo => todo.id)).toEqual([
    'aaaaa',
    'bbbbb',
    'ccccc',
  ])
  expect((await $.command.run(typed('omnifocus nachsenden'))).text).toBe(
    'Alle offenen ToDos sind schon in OmniFocus.',
  )
})

test('a to-do OmniFocus did not take stays to be sent again', async ($, on) => {
  const { clock, toasts, todos, machine } = world(on)

  await $.session.start(START)
  await $.command.run(typed('omnifocus an'))
  machine.isOmniFocusDown = true
  await $.tool.call({ tool: TOOL, add: [{ project: 'Mein Shop', title: 'Eins' }] })
  await drain(clock)

  expect(toasts.at(-1)).toContain('OmniFocus ließ sich nicht erreichen')
  expect(todos()[0]?.sentAt).toBeNull()
  expect((await $.command.run(typed('omnifocus'))).text).toContain('1 noch nicht')
})

test('only this session hands over what it captured', async ($, on) => {
  const { clock, ran, put } = world(on)

  put(
    FILE,
    JSON.stringify({
      v: 1,
      omnifocus: { isOn: true, folder: 'Claude', since: NOW - 10_000, projects: [] },
      todos: [
        { id: 'other', project: 'Garten', title: 'Von nebenan', session: 'sess-2', createdAt: NOW - 1000, doneAt: null },
      ],
    }),
  )
  await $.session.start(START)
  await drain(clock)

  expect(links(ran)).toEqual([])
})

const OPEN_LIST = JSON.stringify({
  v: 1,
  todos: [
    { id: 'aaaaa', project: 'App', title: 'Eins', createdAt: NOW - 1000, doneAt: null },
    { id: 'bbbbb', kind: 'idea', project: 'App', title: 'Idee', createdAt: NOW - 1000, doneAt: null },
  ],
})

test('with auto_open always, the pane opens whole at the start while a to-do is open', { options: { auto_open: 'always' } }, async ($, on) => {
  const { clock, opened, put } = world(on, { surfaces: ['terminal'] })

  put(FILE, OPEN_LIST)
  await $.session.start(START)
  await clock.settle()

  // Whole, not as a widget, and without taking the keys.
  expect(opened).toEqual([{ id: 'todos', title: 'ToDos' }])
})

test('with auto_open always, a list with nothing open opens no pane', { options: { auto_open: 'always' } }, async ($, on) => {
  const { clock, opened, put } = world(on)

  // An idea alone is no to-do; a done to-do is in the archive.
  put(
    FILE,
    JSON.stringify({
      v: 1,
      todos: [
        { id: 'aaaaa', project: 'App', title: 'Eins', createdAt: NOW - 1000, doneAt: NOW - 500 },
        { id: 'bbbbb', kind: 'idea', project: 'App', title: 'Idee', createdAt: NOW - 1000, doneAt: null },
      ],
    }),
  )
  await $.session.start(START)
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await clock.settle()

  expect(opened).toEqual([])
})

test('with auto_open always, a pane the app dropped is back when a surface attaches', { options: { auto_open: 'always' } }, async ($, on) => {
  const { clock, opened, put } = world(on)

  put(FILE, OPEN_LIST)
  await $.session.start(START)
  await clock.settle()

  expect(opened).toHaveLength(1)

  // The surface lost the pane; the next one to attach opens it again.
  opened.length = 0
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await clock.settle()

  expect(opened).toEqual([{ id: 'todos', title: 'ToDos' }])

  // A capture opens it whole too, not as a widget.
  opened.length = 0
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Zwei' }] })
  await clock.settle()

  expect(opened).toEqual([{ id: 'todos', title: 'ToDos' }])
})

test('with auto_open always, a new start opens the pane again', { options: { auto_open: 'always' } }, async ($, on) => {
  const { clock, opened, put } = world(on)

  put(FILE, OPEN_LIST)
  await $.session.start(START)
  await clock.settle()
  opened.length = 0

  // A restart, or the desktop app waking a session it paused.
  await $.session.start(START)
  await clock.settle()

  expect(opened).toEqual([{ id: 'todos', title: 'ToDos' }])
})

test('by default the pane opens whole at the start, and with a capture where no widget is drawn', async ($, on) => {
  const { clock, opened, put } = world(on, { surfaces: ['terminal'] })

  put(FILE, OPEN_LIST)
  await $.session.start(START)
  await clock.settle()

  expect(opened).toEqual([{ id: 'todos', title: 'ToDos' }])

  opened.length = 0
  await $.tool.call({ tool: TOOL, add: [{ project: 'App', title: 'Zwei' }] })
  await clock.settle()

  expect(opened).toEqual([{ id: 'todos', title: 'ToDos' }])
})

// A list where this session ('sess-1') captured in App, another chat in
// Verein, and Garten has items from before sessions were recorded.
const SESSIONS = JSON.stringify({
  v: 1,
  todos: [
    { id: 'aaaaa', project: 'App', title: 'Eins', createdAt: NOW - 3000, doneAt: null, session: 'sess-1', chat: 'App-Release vorbereiten' },
    { id: 'bbbbb', project: 'Verein', title: 'Zwei', createdAt: NOW - 1000, doneAt: null, session: 'sess-7', chat: 'Vereinsfeier' },
    { id: 'ccccc', project: 'Garten', title: 'Drei', createdAt: NOW - 2000, doneAt: null },
  ],
})

type Seen = {
  find: (query: { key: string }) => Promise<{ props: Record<string, unknown> } | undefined>
  unmount: () => Promise<void>
}

// The project a drawing of the pane shows, by its picker's value.
async function shownProject(ui: Seen): Promise<unknown> {
  const value = (await ui.find({ key: 'project' }))?.props.value

  await ui.unmount()

  return value
}

test('/todos opens on the project this session captured in, not on every project', async ($, on) => {
  const { put } = world(on)

  put(FILE, SESSIONS)
  await $.session.start(START)
  await $.command.run(typed(''))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect((await ui.find({ key: 'project' }))?.props.value).toBe('app')
  expect(await titles(ui)).toEqual(['Eins'])
  await ui.unmount()
})

test('opened by itself at the start, the pane shows the session\'s project too', async ($, on) => {
  const { clock, put } = world(on)

  put(FILE, SESSIONS)
  await $.session.start(START)
  await clock.settle()

  expect(await shownProject(await $.ui.mount({ ...PANE, surface: 'desktop' }))).toBe('app')
})

test('under a new session id, the chat\'s title finds the project', async ($, on) => {
  const { machine, put } = world(on)

  put(FILE, SESSIONS)
  machine.session = 'sess-9'
  await $.session.start(START)
  await $.classic.UserPromptSubmit({ prompt: 'weiter', session_title: 'Vereinsfeier' })
  await $.command.run(typed(''))

  expect(await shownProject(await $.ui.mount({ ...PANE, surface: 'desktop' }))).toBe('verein')
})

test('with nothing on record, the project the chat\'s title names is shown', async ($, on) => {
  const { machine, put } = world(on)

  put(FILE, SESSIONS)
  machine.session = 'sess-5'
  await $.session.start(START)
  await $.classic.UserPromptSubmit({ prompt: 'los', session_title: 'Garten: Beete planen' })
  await $.command.run(typed(''))

  expect(await shownProject(await $.ui.mount({ ...PANE, surface: 'desktop' }))).toBe('garten')
})

test('with nothing known about the session, /todos shows every project', async ($, on) => {
  const { machine, put } = world(on)

  put(FILE, SESSIONS)
  machine.session = 'sess-5'
  await $.session.start(START)
  await $.classic.UserPromptSubmit({ prompt: 'los', session_title: 'Steuern 2026' })
  await $.command.run(typed(''))

  expect(await shownProject(await $.ui.mount({ ...PANE, surface: 'desktop' }))).toBe('*')
})

test('a project Claude reads becomes the session\'s, and the store keeps it', async ($, on) => {
  const { put, stored } = world(on)

  put(FILE, SESSIONS)
  await $.session.start(START)
  await $.tool.call({ tool: TOOL, project: 'Garten' })
  await $.command.run(typed(''))

  expect(await shownProject(await $.ui.mount({ ...PANE, surface: 'desktop' }))).toBe('garten')
  expect(homesFrom(stored.get('session-projects')?.value).sessions['sess-1']?.[0]).toBe('garten')
})

test('a project the store remembers for this session wins over older records', async ($, on) => {
  const { put } = world(on, {
    store: { 'session-projects': { sessions: { 'sess-1': ['verein', NOW - 10] }, chats: {} } },
  })

  put(FILE, SESSIONS)
  await $.session.start(START)
  await $.command.run(typed(''))

  expect(await shownProject(await $.ui.mount({ ...PANE, surface: 'desktop' }))).toBe('verein')
})

test('/todos goes back to the session\'s project after the person picked another', async ($, on) => {
  const { put } = world(on)

  put(FILE, SESSIONS)
  await $.session.start(START)
  await $.command.run(typed(''))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.select({ key: 'project', value: 'verein' })

  expect(await titles(ui)).toEqual(['Zwei'])

  await $.command.run(typed(''))

  expect((await ui.find({ key: 'project' }))?.props.value).toBe('app')
  await ui.unmount()
})

test('an item typed with /todos lands in the session\'s project, an idea on its roadmap', async ($, on) => {
  const { put, todos } = world(on)

  put(FILE, SESSIONS)
  await $.session.start(START)
  await $.command.run(typed('Store-Text schreiben'))
  await $.command.run(typed('idee Dunkles Design'))

  expect(todos().find(todo => todo.title === 'Store-Text schreiben')?.project).toBe('App')
  expect(todos().find(todo => todo.title === 'Dunkles Design')).toMatchObject({ project: 'App', kind: 'idea' })
})

function projectNamed(name: string): Project {
  return { slug: slug(name), name, open: 1, ideas: 0, flagged: 0, done: 0, touchedAt: 0 }
}

test('a title names a project only in whole words, the longest name first', () => {
  const projects = ['App', 'Mein Shop', 'Shop', 'Allgemein', 'Privat', 'maxi.de'].map(projectNamed)

  expect(projectInTitle(projects, 'Mein Shop: Zahlungsarten')).toBe('meinshop')
  expect(projectInTitle(projects, 'Shop-Texte')).toBe('shop')
  expect(projectInTitle(projects, 'App-Release vorbereiten')).toBe('app')
  expect(projectInTitle(projects, 'Happy Hour')).toBe('')
  expect(projectInTitle(projects, 'Private Notizen')).toBe('')
  expect(projectInTitle(projects, 'Allgemein')).toBe('')
  expect(projectInTitle(projects, 'Relaunch maxi.de')).toBe('maxide')
})

test('the store keeps the newest sessions and chats, and nothing it cannot read', () => {
  const junk = homesFrom({ sessions: { a: ['x', 1], b: 'kaputt', c: [2, 2] }, chats: [] })

  expect(junk).toEqual({ sessions: { a: ['x', 1] }, chats: {} })
  expect(homesFrom('nichts')).toEqual({ sessions: {}, chats: {} })

  const two = withHome(junk, { session: 'b', chat: 'Chat' }, 'y', 5, 2)
  const three = withHome(two, { session: 'c', chat: '' }, 'z', 9, 2)

  expect(three.sessions).toEqual({ c: ['z', 9], b: ['y', 5] })
  expect(three.chats).toEqual({ Chat: ['y', 5] })
})
