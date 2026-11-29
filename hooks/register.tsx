import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  PromptComposeSection,
  Register,
  Timer,
} from 'claude-code'

import type { Board, Todo, View } from '../types'
import {
  EVERY,
  LOOSE,
  add,
  asTask,
  briefing,
  complete,
  day,
  doneOf,
  draftsOf,
  flagged,
  isPassive,
  listing,
  nameOf,
  notice,
  openOf,
  parse,
  placed,
  projectsOf,
  refsOf,
  reopened,
  report,
  serialize,
  slug,
  targetOf,
} from './board'
import type { Outcome } from './board'

const TOOL = 'mcp__project-todos__update'
const PANE = 'todos'
const TITLE = 'ToDos'

// How often an open pane looks whether another session wrote the file.
const POLL_MS = 5000

// The empty checkbox an open to-do carries: pressed, the to-do is done. No
// surface has a checkbox element, so it is a Button whose whole label is this.
const BOX = '☐'

// The newest archive rows drawn; the rest are counted.
const ARCHIVE_ROWS = 100

const DESCRIPTION = `Keeps the user's standing to-do list, one list per project. This is not your own task list for the work in progress: it holds what is still open for the user after you have replied. They see it in a panel, tick items off and flag them.

Call it before you send a reply that leaves real work open which would otherwise be lost when this conversation ends: a step only the user can take (an account, a payment, a click in an admin panel, a device, a call), a decision or an answer they owe someone, a follow-up you named and did not do, something left unfinished, unpublished or unverified. One item per thing to do. Do not add what you are about to do yourself in this turn, what is already done, a question you ask in this reply and wait on, an idea nobody decided to pursue, or a remark nobody has to act on.

add: each item names the project it belongs to, by the name the user uses for it (a product, client or repository; reuse the exact name of a project already on the list), a title (a short imperative phrase in the user's language that still makes sense weeks from now), a description (one to three sentences in the user's language: what exactly is to do and what it takes, such as where, which values and why, so nobody has to reread this conversation) and, where one fits, a link: the absolute path of the file, or the URL of the artifact, pull request or page the item is about.

done: the ids of open items that are now done, because you completed them in this session or the user says so. They move to the archive, where the user can reactivate them.

With neither add nor done it reads the list: every open item, or those of project. Every result lists what is open in the projects it touched, with ids.`

const SCHEMA = {
  type: 'object',
  properties: {
    add: {
      type: 'array',
      description: 'Items that are still open for the user after your reply.',
      items: {
        type: 'object',
        properties: {
          project: {
            type: 'string',
            description:
              'The project the item belongs to, by the name the user uses for it. Reuse the exact name of a project already on the list.',
          },
          title: {
            type: 'string',
            description:
              "A short imperative phrase in the user's language that still makes sense weeks from now.",
          },
          description: {
            type: 'string',
            description:
              "One to three sentences in the user's language: what exactly is to do and what it takes.",
          },
          link: {
            type: 'string',
            description:
              'Optional. The absolute path of the file, or the URL of the artifact, pull request or page the item is about.',
          },
        },
        required: ['project', 'title'],
      },
    },
    done: {
      type: 'array',
      description: 'The ids of open items that are now done.',
      items: { type: 'string' },
    },
    project: {
      type: 'string',
      description: 'With neither add nor done: read the open items of this project alone.',
    },
  },
}

const RULES: PromptComposeSection = {
  id: 'project-todos:rules',
  scope: 'session',
  text: `# Project to-do list

The user keeps a standing to-do list per project, kept with the \`${TOOL}\` tool. It is separate from your own task list for the work in progress. Before you send a reply that leaves real work open for later (a step only the user can take, a decision they owe, a follow-up you named but did not do, something unfinished or unverified), add each such item with that tool, so that it is not lost when this conversation ends. When an item on the list gets done, in this session or by the user's word, check it off with the same tool.`,
}

const EMPTY: Board = { rev: 0, todos: [] }
const START: View = {
  tab: 'open',
  project: EVERY,
  isPinned: false,
  expanded: '',
  entry: 0,
  newer: '',
}

// Change a tag when the value's fields change: it declines what an earlier
// version of this module stored, which outlives a reload.
const board = atom({ plugin: 'project-todos', key: 'board' } as const, EMPTY, {
  shape: 'board-1',
})
const view = atom({ plugin: 'project-todos', key: 'view' } as const, START, {
  shape: 'view-2',
})

// The options, and what this load of the module worked out: they start over at
// a reload, and each is found again on first use.
let folder = ''
let opens = 'capture'
let file = ''
let watch: Timer | undefined

// The version this copy of the module was loaded as. A session keeps its copy
// until its plugins are loaded again, so the folder may hold a newer one.
let loaded = ''

// The project Claude last wrote to in this session: where a to-do typed with
// no project goes.
let current = ''

function said(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function homeOf($: EngineInterface): Promise<string> {
  return (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE')) ?? ''
}

async function pathOf($: EngineInterface): Promise<string> {
  if (file !== '') {
    return file
  }

  const home = await homeOf($)
  const wanted = folder.trim()
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${home}/.claude`
  const base =
    wanted === '' ? `${config}/project-todos` : wanted.replace(/^~(?=\/|$)/, home)

  file = `${base.replace(/\/+$/, '')}/todos.json`

  return file
}

async function load($: EngineInterface): Promise<Board> {
  const path = await pathOf($)

  if (!(await $.fs.exists(path))) {
    return EMPTY
  }

  let todos: Todo[]

  try {
    todos = parse(await $.fs.read(path))
  } catch {
    // Another session may be halfway through writing it: look once more.
    await $.clock.sleep(80)

    try {
      todos = parse(await $.fs.read(path))
    } catch {
      // Left as it is, never written over: the person may want to mend it.
      throw new Error(`${path} is not readable as JSON`)
    }
  }

  const { mtimeMs } = await $.fs.stat(path)

  return { rev: mtimeMs, todos }
}

/** Reads the file again where it changed, so the pane draws what is there. */
async function sync($: EngineInterface): Promise<Board> {
  const next = await load($)
  const held = await read($, board)

  if (held.rev !== next.rev || held.todos.length !== next.todos.length) {
    await update($, board, () => next)
  }

  return next
}

/**
 * Changes the list in the file. Sessions share the file, so `apply` is run on
 * what the file holds now, and again if another session wrote in between: it
 * must give the same result when applied to its own outcome.
 */
async function change(
  $: EngineInterface,
  apply: (todos: readonly Todo[]) => Todo[],
): Promise<Board> {
  const path = await pathOf($)
  let todos: Todo[] = []

  for (let attempt = 0; attempt < 3; attempt += 1) {
    todos = apply((await load($)).todos)

    const text = serialize(todos)

    await $.fs.write(path, text)

    if ((await $.fs.read(path)) === text) {
      break
    }
  }

  const { mtimeMs } = await $.fs.stat(path)
  const next: Board = { rev: mtimeMs, todos }

  await update($, board, () => next)

  return next
}

/** The version in the mod's own manifest, as its folder holds it now. */
async function versionOnDisk($: EngineInterface): Promise<string> {
  const manifest: unknown = JSON.parse(
    await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`),
  )
  const version =
    typeof manifest === 'object' && manifest !== null && 'version' in manifest
      ? manifest.version
      : ''

  return typeof version === 'string' ? version : ''
}

/**
 * Notes in the view whether the folder holds another version than the one this
 * session loaded, so the pane can say so. A mod cannot load itself again: the
 * engine keeps `/reload-plugins` to the person at the keyboard.
 */
async function lookForNewer($: EngineInterface): Promise<void> {
  if (loaded === '') {
    return
  }

  try {
    const found = await versionOnDisk($)
    const newer = found !== '' && found !== loaded ? found : ''

    if ((await read($, view)).newer !== newer) {
      await update($, view, held => ({ ...held, newer }))
    }
  } catch (error) {
    $.ui.log(`version not read: ${said(error)}`, { to: 'debug' })
  }
}

async function poll($: EngineInterface): Promise<void> {
  await lookForNewer($)

  try {
    const panes = await $.ui.panes()

    if (!panes.some(pane => pane.id === PANE)) {
      watch?.cancel()
      watch = undefined

      return
    }

    await sync($)
  } catch (error) {
    $.ui.log(`todos.json not read: ${said(error)}`, { to: 'debug' })
  }
}

function watchFile($: EngineInterface): void {
  watch ??= $.clock.every(POLL_MS, () => {
    void poll($)
  })
}

/**
 * Opens the pane. Asked for by the person it opens whole; opened by a capture
 * it starts as a widget, and only where the desktop app draws one.
 */
async function show($: EngineInterface, isAsked: boolean): Promise<boolean> {
  const isUp = (await $.ui.panes()).some(pane => pane.id === PANE)

  if (isAsked) {
    const { isPlaced } = await $.ui.open({ id: PANE, title: TITLE, focus: true })

    watchFile($)
    void lookForNewer($)

    return isPlaced
  }

  if (isUp) {
    watchFile($)

    return true
  }

  if (!(await $.session.surfaces()).includes('desktop')) {
    return false
  }

  const { isPlaced } = await $.ui.open({
    id: PANE,
    title: TITLE,
    placement: 'widget',
  })

  watchFile($)

  return isPlaced
}

/** The tool: adds, checks off, or reads; answers the text the model reads. */
async function serve(
  $: EngineInterface,
  input: Readonly<Record<string, unknown>>,
): Promise<string> {
  const refs = refsOf(input.done)
  const cwd = await $.session.cwd()
  const home = await homeOf($)
  const drafts = draftsOf(input.add).map(draft => ({
    ...draft,
    link: placed(draft.link, cwd, home),
  }))

  if (drafts.length === 0 && refs.length === 0) {
    const { todos } = await sync($)

    return listing(todos, typeof input.project === 'string' ? input.project : '')
  }

  const now = await $.clock.now()
  let outcome: Outcome = { added: [], known: [], done: [], stale: [], missing: [] }

  const next = await change($, todos => {
    const more = add(todos, drafts, now, 'claude')
    const less = complete(more.todos, refs, now, 'claude')

    outcome = { ...less, added: more.added, known: more.known }

    return less.todos
  })

  const [touched] = [...outcome.added, ...outcome.known, ...outcome.done]

  if (touched !== undefined) {
    current = slug(touched.project)
    await update($, view, held =>
      held.isPinned ? held : { ...held, project: current },
    )
  }

  const line = notice(outcome)

  if (line !== '') {
    $.ui.toast(line)
  }

  if (outcome.added.length > 0 && opens !== 'never') {
    void show($, false).catch(() => undefined)
  }

  return report(outcome, next.todos)
}

/**
 * A to-do the person typed. `Project: title` goes to that project when it is
 * on the list; anything else to `into`, the project in view, the one Claude
 * last wrote to, or the loose pile.
 */
async function addByHand(
  $: EngineInterface,
  typed: string,
  into: string,
): Promise<Todo | undefined> {
  const { todos } = await load($)
  const shown = await read($, view)
  const cut = typed.indexOf(':')
  const named =
    cut > 0
      ? projectsOf(todos).find(one => one.slug === slug(typed.slice(0, cut)))
      : undefined
  const title = (named === undefined ? typed : typed.slice(cut + 1)).trim()
  const project =
    named?.name ??
    (into !== ''
      ? into
      : nameOf(todos, shown.project !== EVERY ? shown.project : current || LOOSE))

  if (title === '') {
    return undefined
  }

  const [draft] = draftsOf([{ project, title }])

  if (draft === undefined) {
    return undefined
  }

  const now = await $.clock.now()
  let made: Todo | undefined

  await change($, held => {
    const more = add(held, [draft], now, 'user')

    made = more.added[0] ?? more.known[0]

    return more.todos
  })
  await update($, view, (held): View => ({
    ...held,
    entry: held.entry + 1,
    tab: 'open',
  }))

  return made
}

/** Runs what a press or an entry asked for: a list that cannot be changed is said, not thrown. */
async function guarded($: EngineInterface, work: Promise<unknown>): Promise<void> {
  try {
    await work
  } catch (error) {
    $.ui.toast(`Die ToDo-Liste ließ sich nicht ändern: ${said(error)}`)
  }
}

async function finish($: EngineInterface, id: string): Promise<void> {
  const now = await $.clock.now()

  await change($, todos => complete(todos, [id], now, 'user').todos)
}

async function revive($: EngineInterface, id: string): Promise<void> {
  const now = await $.clock.now()

  await change($, todos => reopened(todos, id, now))
}

async function mark($: EngineInterface, id: string): Promise<void> {
  let wanted: boolean | undefined

  await change($, todos => {
    wanted ??= !(todos.find(todo => todo.id === id)?.isFlagged ?? false)

    return flagged(todos, id, wanted)
  })
}

/**
 * Puts a to-do in the prompt box as a task for Claude. What the person has
 * typed there stays: the task goes after it, never over it.
 */
async function intoChat($: EngineInterface, todo: Todo): Promise<void> {
  try {
    const draft = await $.prompt.read()
    const lead =
      draft.text.trim() === '' ? '' : draft.text.endsWith('\n') ? '\n' : '\n\n'
    const { isFilled, refusal } = await $.prompt.fill({
      text: `${lead}${asTask(todo)}`,
      mode: 'append',
    })

    // `unanswered`: an app was asked and did not say; the text may be there.
    if (!isFilled && refusal !== 'unanswered') {
      $.ui.toast(
        refusal === 'dialog'
          ? 'Erst den offenen Dialog schließen, dann noch einmal.'
          : refusal === 'no_composer'
            ? 'Hier gibt es kein Eingabefeld für den Chat.'
            : 'Der Text ließ sich nicht ins Eingabefeld legen.',
      )
    }
  } catch (error) {
    $.ui.toast(`Ließ sich nicht in den Chat übernehmen: ${said(error)}`)
  }
}

/**
 * Follows a to-do's link on the person's machine: a page in the browser, a
 * document in its app, any other file shown in its folder (never run).
 */
async function follow($: EngineInterface, link: string): Promise<void> {
  const target = targetOf(link)

  if (target === undefined || target.kind === 'note') {
    return
  }

  try {
    const { platform } = await $.session.info()
    const where = target.kind === 'web' ? target.href : target.path
    let isShown = target.kind === 'web'

    if (target.kind === 'file') {
      if (!(await $.fs.exists(where))) {
        $.ui.toast(`Nicht gefunden: ${where}`)

        return
      }

      const { kind } = await $.fs.stat(where)

      isShown = kind === 'dir' || isPassive(where)
    }

    const folderOf = where.replace(/\/[^/]*$/, '') || '/'
    const argv =
      platform === 'macos'
        ? isShown
          ? ['open', where]
          : ['open', '-R', where]
        : platform === 'windows'
          ? ['explorer.exe', isShown ? where : `/select,${where}`]
          : ['xdg-open', isShown ? where : folderOf]
    const { exitCode } = await $.process.run(argv, { timeoutMs: 10_000 })

    if (exitCode !== 0) {
      $.ui.toast(`Ließ sich nicht öffnen: ${where}`)
    }
  } catch (error) {
    $.ui.toast(`Ließ sich nicht öffnen: ${said(error)}`)
  }
}

/** The open list as text, for a `/todos` whose pane no surface draws. */
function printed(todos: readonly Todo[]): string {
  const lines = projectsOf(todos)
    .filter(project => project.open > 0)
    .flatMap(project => [
      `${project.name} (${project.open})`,
      ...openOf(todos, project.slug).map(
        todo => `  ${todo.isFlagged ? '⚑' : BOX} ${todo.title}`,
      ),
    ])

  return lines.length === 0 ? 'Keine offenen ToDos.' : lines.join('\n')
}

export const register: Register = (on, options) => {
  folder = typeof options.data_dir === 'string' ? options.data_dir : ''
  opens = typeof options.auto_open === 'string' ? options.auto_open : 'capture'
  file = ''

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'update',
      description: DESCRIPTION,
      inputSchema: SCHEMA,
      isDeferred: false,
    })
    await $.command.register({
      name: 'todos',
      description: 'ToDo-Liste der Projekte zeigen oder ein ToDo anlegen',
      argumentHint: '[Projekt: Titel]',
    })

    loaded = await versionOnDisk($).catch(() => '')

    try {
      // This copy is the folder's: a note an earlier copy left is out of date.
      await lookForNewer($)
      await sync($)

      // A pane that stayed up through a reload is watched again.
      if ((await $.ui.panes()).some(pane => pane.id === PANE)) {
        watchFile($)
      }
    } catch (error) {
      $.ui.log(`todos.json not read: ${said(error)}`, { to: 'debug' })
    }

    return next(e)
  })

  // The model's call is answered here, ahead of the permission check: the tool
  // writes nothing but this mod's own list.
  on('tool.call', { tool: 'mcp__project-todos__update' }, async ($, e) => {
    try {
      return { result: await serve($, e) }
    } catch (error) {
      return {
        deny: `The to-do list could not be updated: ${said(error)}. Tell the user; nothing was saved.`,
      }
    }
  }).catch(() => ({
    deny: 'The to-do list could not be updated. Tell the user; nothing was saved.',
  }))

  // A subagent reports to the conversation that started it, which decides what
  // stays open for the user.
  on('tool.offer', { tool: 'mcp__project-todos__update' }, ($, e) => ({
    isOffered: e.agentId === undefined,
  }))

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const isListed = composed.sections.some(section => section.id === RULES.id)

    return isListed || !e.tools.includes(TOOL)
      ? composed
      : { sections: [...composed.sections, RULES] }
  })

  on('prompt.context', async ($, e, next) => {
    const context = await next(e)

    try {
      const text = briefing((await load($)).todos, TOOL)
      const isListed = context.blocks.some(block => block.name === 'projectTodos')

      return text === '' || isListed
        ? context
        : { ...context, blocks: [...context.blocks, { name: 'projectTodos', text }] }
    } catch {
      // A list that cannot be read tells the conversation nothing.
      return context
    }
  })

  on('command.run', { command: 'todos' }, async ($, e) => {
    const typed = e.args.trim()

    try {
      const made = typed === '' ? undefined : await addByHand($, typed, '')
      const { todos } = await sync($)
      const isPlaced = await show($, true)
      const head =
        made === undefined ? '' : `Angelegt in ${made.project}: ${made.title}\n`

      return {
        text: isPlaced ? `${head}ToDo-Liste geöffnet.` : `${head}${printed(todos)}`,
        isTextDisplayOnly: true,
      }
    } catch (error) {
      return {
        text: `ToDo-Liste: ${said(error)}`,
        isTextDisplayOnly: true,
      }
    }
  })

  if (opens === 'start') {
    on('session.attach', async ($, e, next) => {
      const attached = await next(e)

      if (e.surface === 'desktop') {
        void sync($)
          .then(({ todos }) =>
            todos.some(todo => todo.doneAt === null) ? show($, false) : false,
          )
          .catch(() => undefined)
      }

      return attached
    })
  }

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Link, Select, Text } = $.ui.resolve(e)
    const { todos } = await read($, board)
    const shown = await read($, view)
    const projects = projectsOf(todos)
    const project = projects.find(one => one.slug === shown.project)
    const scope = project?.slug ?? EVERY
    const open = openOf(todos, scope)
    const done = doneOf(todos, scope)
    const isEvery = scope === EVERY

    // The widget: what reads at a glance, since a click may not reach it.
    if (e.props.placement === 'widget') {
      const marked = open.filter(todo => todo.isFlagged).length

      return (
        <Box flexDirection="column" gap="xs">
          <Text weight="semibold">
            {project === undefined ? TITLE : `${TITLE} · ${project.name}`}
          </Text>
          <Text dimColor size="footnote">
            {open.length} offen{marked > 0 ? ` · ${marked} markiert` : ''}
          </Text>
          {open.slice(0, 3).map(todo => (
            <Text size="footnote" wrap="truncate-end">
              {todo.isFlagged ? '⚑ ' : `${BOX} `}
              {todo.title}
            </Text>
          ))}
        </Box>
      )
    }

    // A description longer than about two of the pane's lines gets a toggle.
    const twoLines = Math.max(40, (e.props.bodyColumns - 6) * 2)

    const tab = (name: View['tab'], label: string) =>
      shown.tab === name ? (
        <Text weight="semibold">{label}</Text>
      ) : (
        <Button
          key={`tab:${name}`}
          plain
          dimColor
          label={label}
          onPress={() =>
            update($, view, held => ({ ...held, tab: name, expanded: '' }))
          }
        />
      )

    const linked = (todo: Todo) => {
      const target = targetOf(todo.link)

      if (target === undefined) {
        return null
      }

      if (target.kind === 'note') {
        return (
          <Text dimColor size="footnote">
            {target.label}
          </Text>
        )
      }

      // A surface opens an https link by itself; a file and a plain http
      // address go through the machine's own opener.
      return target.kind === 'web' && /^https:/i.test(target.href) ? (
        <Link href={target.href} label={`↗ ${target.label}`} />
      ) : (
        <Button
          key={`link:${todo.id}`}
          plain
          dimColor
          label={`↗ ${target.label}`}
          onPress={() => follow($, todo.link)}
        />
      )
    }

    const row = (todo: Todo, hasProject: boolean) => {
      const isWhole = shown.expanded === todo.id
      const isLong = todo.description.length > twoLines

      return (
        <Box flexDirection="row" gap="sm">
          <Button
            key={`done:${todo.id}`}
            plain
            dimColor
            label={BOX}
            onPress={() => guarded($, finish($, todo.id))}
          />
          <Box flexDirection="column" flexGrow={1} flexShrink={1}>
            <Text weight="medium">{todo.title}</Text>
            {hasProject && (
              <Text dimColor size="caption">
                {todo.project}
              </Text>
            )}
            {todo.description !== '' && (
              <Text dimColor size="footnote" {...(isWhole ? {} : { maxLines: 2 })}>
                {todo.description}
              </Text>
            )}
            <Box flexDirection="row" gap="md" flexWrap="wrap" alignItems="center">
              <Button
                key={`chat:${todo.id}`}
                plain
                dimColor
                label="In den Chat"
                onPress={() => intoChat($, todo)}
              />
              {linked(todo)}
              {isLong && (
                <Button
                  key={`more:${todo.id}`}
                  plain
                  dimColor
                  label={isWhole ? 'weniger' : 'mehr'}
                  onPress={() =>
                    update($, view, held => ({
                      ...held,
                      expanded: held.expanded === todo.id ? '' : todo.id,
                    }))
                  }
                />
              )}
            </Box>
          </Box>
          <Button
            key={`flag:${todo.id}`}
            plain
            label={todo.isFlagged ? 'Markierung entfernen' : 'Markieren'}
            onPress={() => guarded($, mark($, todo.id))}
          >
            {todo.isFlagged ? <Text color="claude">⚑</Text> : <Text dimColor>⚐</Text>}
          </Button>
        </Box>
      )
    }

    const group = (name: string, rows: readonly Todo[], hasProject: boolean) => (
      <Box flexDirection="column" gap="sm">
        <Text dimColor size="footnote" weight="semibold">
          {name} · {rows.length}
        </Text>
        <Box flexDirection="column" gap="md">
          {rows.map(todo => row(todo, hasProject))}
        </Box>
      </Box>
    )

    // Every project at once: what is flagged leads, then each project's rest.
    const marked = open.filter(todo => todo.isFlagged)
    const openRows = !isEvery ? (
      open.map(todo => row(todo, false))
    ) : (
      <Box flexDirection="column" gap="lg">
        {marked.length > 0 && group('Markiert', marked, true)}
        {projects.map(one => {
          const rest = openOf(todos, one.slug).filter(todo => !todo.isFlagged)

          return rest.length > 0 ? group(one.name, rest, false) : null
        })}
      </Box>
    )

    const archived = (todo: Todo) => (
      <Box flexDirection="row" gap="sm">
        <Button
          key={`undo:${todo.id}`}
          plain
          dimColor
          label="Reaktivieren"
          onPress={() => guarded($, revive($, todo.id))}
        >
          ↩
        </Button>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Text dimColor>{todo.title}</Text>
          <Text dimColor size="caption">
            {[
              day(todo.doneAt ?? 0),
              ...(isEvery ? [todo.project] : []),
              ...(todo.doneBy === 'claude' ? ['von Claude abgehakt'] : []),
            ].join(' · ')}
          </Text>
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column" gap="md" paddingX="sm">
        {shown.newer !== '' && (
          <Text color="warning" size="footnote">
            Neue Fassung {shown.newer} liegt bereit. /reload-plugins lädt sie in dieser Session.
          </Text>
        )}
        <Box flexDirection="row" gap="md" alignItems="center" flexWrap="wrap">
          {tab('open', `Offen ${open.length}`)}
          {tab('archive', `Archiv ${done.length}`)}
          {projects.length > 1 && (
            <Select
              key="project"
              value={scope}
              options={[
                { value: EVERY, label: 'Alle Projekte' },
                ...projects.map(one => ({
                  value: one.slug,
                  label: one.open > 0 ? `${one.name} (${one.open})` : one.name,
                })),
              ]}
              onSelect={value => {
                void update($, view, held => ({
                  ...held,
                  project: value,
                  isPinned: true,
                  expanded: '',
                }))
              }}
            />
          )}
        </Box>

        {shown.tab === 'open' && (
          <Box flexDirection="column" gap="md">
            {open.length === 0 && (
              <Text dimColor>
                {todos.length === 0
                  ? 'Noch keine ToDos. Claude trägt hier ein, was nach einer Antwort offen bleibt.'
                  : 'Nichts offen.'}
              </Text>
            )}
            {openRows}
            {project !== undefined && (
              <Input
                key={`new:${shown.entry}`}
                placeholder={`Neues ToDo in ${project.name}`}
                submitLabel="anlegen"
                onSubmit={value => {
                  void guarded($, addByHand($, value, project.name))
                }}
              />
            )}
          </Box>
        )}

        {shown.tab === 'archive' && (
          <Box flexDirection="column" gap="md">
            <Text dimColor size="footnote">
              {done.length === 0
                ? 'Noch nichts erledigt.'
                : 'Erledigt, das Neueste zuerst. ↩ holt ein ToDo zurück.'}
            </Text>
            {done.slice(0, ARCHIVE_ROWS).map(archived)}
            {done.length > ARCHIVE_ROWS && (
              <Text dimColor size="footnote">
                … und {done.length - ARCHIVE_ROWS} ältere
              </Text>
            )}
          </Box>
        )}
      </Box>
    )
  })
}
