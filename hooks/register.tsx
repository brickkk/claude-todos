import { atom, read, update } from 'claude-code'
import type {
  Color,
  EngineInterface,
  PromptComposeSection,
  Register,
  Timer,
} from 'claude-code'

import type { Board, Doc, Todo, View } from '../types'
import {
  EVERY,
  LOOSE,
  NO_OMNIFOCUS,
  add,
  asTask,
  briefing,
  complete,
  day,
  doneOf,
  draftsOf,
  flagged,
  homesFrom,
  ideasOf,
  isDue,
  isMade,
  isPassive,
  lastTitle,
  listing,
  nameOf,
  notice,
  omnifocusProject,
  openOf,
  parse,
  placed,
  projectInTitle,
  projectLink,
  projectOfSession,
  projectsOf,
  promote,
  refsOf,
  reopened,
  report,
  serialize,
  slug,
  targetOf,
  taskLink,
  withHome,
} from './board'
import type { Origin, Outcome, Project } from './board'

const TOOL = 'mcp__project-todos__update'
const PANE = 'todos'
const TITLE = 'ToDos'

// The key under which the store keeps which project each session and each
// chat last worked on.
const HOMES = 'session-projects'

// How often an open pane looks whether another session wrote the file.
const POLL_MS = 5000

// The empty checkbox an open item carries: pressed, the item is done. No
// surface has a checkbox element, so it is a Button whose whole label is this.
const BOX = '☐'

// The newest archive rows drawn; the rest are counted.
const ARCHIVE_ROWS = 100

// OmniFocus 4, named so a link never lands in an older OmniFocus that also
// answers omnifocus: links; any other is reached by the link alone.
const OMNIFOCUS_APP = 'com.omnigroup.OmniFocus4'

// After OmniFocus was asked to make a project: the wait before the first task
// is added to it. Between two tasks: the wait before the next.
const SETTLE_MS = 900
const GAP_MS = 300

// The colors a project's dot and bar take, all of them Claude Code's own.
const HUES: readonly Color[] = [
  'claude',
  'suggestion',
  'planMode',
  'autoAccept',
  'permission',
  'success',
  'remember',
  'ide',
]

const DESCRIPTION = `Keeps the user's standing to-do list and roadmap, one per project. This is not your own task list for the work in progress: the to-do list holds what is still open for the user after you have replied, the roadmap the ideas nobody has decided on yet. The user sees both in a panel, ticks items off, flags them and turns ideas into to-dos.

add: to-dos. Call it before you send a reply that leaves real work open which would otherwise be lost when this conversation ends: a step only the user can take (an account, a payment, a click in an admin panel, a device, a call), a decision or an answer they owe someone, a follow-up you named and did not do, something left unfinished, unpublished or unverified. One item per thing to do. Do not add what you are about to do yourself in this turn, what is already done, a question you ask in this reply and wait on, or a remark nobody has to act on.

ideas: the roadmap. Ideas and feature suggestions, yours or the user's, that nobody has decided to pursue yet, improvements you propose in a reply included: add each one here, not to the to-dos.

Each item of add or ideas names the project it belongs to, by the name the user uses for it (a product, client or repository; reuse the exact name of a project already on the list), a title (a short imperative phrase in the user's language that still makes sense weeks from now), a description (one to three sentences in the user's language: what exactly is to do and what it takes, such as where, which values and why, so nobody has to reread this conversation) and, where one fits, a link: the absolute path of the file, or the URL of the artifact, pull request or page the item is about.

promote: the ids of roadmap items that are now decided, because the user says so. They become to-dos marked as milestones.

done: the ids of open to-dos or roadmap items that are now done or dropped, because you completed them in this session or the user says so. They move to the archive, where the user can reactivate them.

With none of these it reads the list: every open item, or those of project. Every result lists what is open in the projects it touched, with ids.`

const ITEM = {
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
}

const SCHEMA = {
  type: 'object',
  properties: {
    add: {
      type: 'array',
      description: 'To-dos: what is still open for the user after your reply.',
      items: ITEM,
    },
    ideas: {
      type: 'array',
      description:
        "The roadmap: ideas and feature suggestions, yours or the user's, that nobody has decided to pursue yet.",
      items: ITEM,
    },
    promote: {
      type: 'array',
      description:
        'The ids of roadmap items that are now decided: they become to-dos marked as milestones.',
      items: { type: 'string' },
    },
    done: {
      type: 'array',
      description: 'The ids of open to-dos or roadmap items that are now done or dropped.',
      items: { type: 'string' },
    },
    project: {
      type: 'string',
      description: 'With none of the above: read the open items of this project alone.',
    },
  },
}

const RULES: PromptComposeSection = {
  id: 'project-todos:rules',
  scope: 'session',
  text: `# Project to-do list and roadmap

The user keeps a standing to-do list and a roadmap per project, kept with the \`${TOOL}\` tool. Both are separate from your own task list for the work in progress. Before you send a reply that leaves real work open for later (a step only the user can take, a decision they owe, a follow-up you named but did not do, something unfinished or unverified), add each such item as a to-do with that tool, so that it is not lost when this conversation ends. Ideas and feature suggestions, yours or the user's, that nobody has decided on yet go on the roadmap instead (\`ideas\`). When an item gets done, in this session or by the user's word, check it off with the same tool.`,
}

const EMPTY: Board = { rev: 0, todos: [], omnifocus: NO_OMNIFOCUS }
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
  shape: 'board-2',
})
const view = atom({ plugin: 'project-todos', key: 'view' } as const, START, {
  shape: 'view-3',
})

// The options, and what this load of the module worked out: they start over at
// a reload, and each is found again on first use.
let folder = ''
let opens = 'always'
let file = ''
let watch: Timer | undefined
let isMac = false

// The version this copy of the module was loaded as. A session keeps its copy
// until its plugins are loaded again, so the folder may hold a newer one.
let loaded = ''

// The project Claude last wrote to in this session: where an item typed with
// no project goes.
let current = ''

// The project this load last wrote to the store for this session: it writes
// again only when that changes.
let remembered = ''

// The chat's title as the last prompt, or the session's start, gave it.
let chatTitle = ''

// Whether the person closed the pane by hand since this session started: in
// `always` it then stays closed until something new is captured or the
// session starts again.
let isClosedByHand = false

// The OmniFocus hand-over: its next step, and whether it takes every due
// to-do or only those captured in this session.
let pump: Timer | undefined
let isEveryDue = false

function said(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function hueOf(project: string): Color {
  let hash = 0

  for (const char of slug(project)) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  }

  return HUES[hash % HUES.length] ?? 'claude'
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

  let doc: Doc

  try {
    doc = parse(await $.fs.read(path))
  } catch {
    // Another session may be halfway through writing it: look once more.
    await $.clock.sleep(80)

    try {
      doc = parse(await $.fs.read(path))
    } catch {
      // Left as it is, never written over: the person may want to mend it.
      throw new Error(`${path} is not readable as JSON`)
    }
  }

  const { mtimeMs } = await $.fs.stat(path)

  return { ...doc, rev: mtimeMs }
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
 * Changes the file. Sessions share it, so `apply` is run on what the file
 * holds now, and again if another session wrote in between: it must give the
 * same result when applied to its own outcome.
 */
async function change($: EngineInterface, apply: (doc: Doc) => Doc): Promise<Board> {
  const path = await pathOf($)
  let doc: Doc = EMPTY

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { todos, omnifocus } = await load($)

    doc = apply({ todos, omnifocus })

    const text = serialize(doc)

    await $.fs.write(path, text)

    if ((await $.fs.read(path)) === text) {
      break
    }
  }

  const { mtimeMs } = await $.fs.stat(path)
  const next: Board = { ...doc, rev: mtimeMs }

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

/** Whether the list holds an open to-do, a milestone included. */
function hasOpen(todos: readonly Todo[]): boolean {
  return todos.some(todo => todo.kind === 'todo' && todo.doneAt === null)
}

/**
 * Opens the pane. Asked for by the person it opens whole and takes the keys.
 * In `always` it opens whole, wherever a surface places panes; with no
 * surface attached yet it waits, and shows once one is. Opened by a capture
 * otherwise it starts as a widget, and only where the desktop app draws one.
 */
async function show(
  $: EngineInterface,
  how: 'asked' | 'always' | 'capture',
): Promise<boolean> {
  const isUp = (await $.ui.panes()).some(pane => pane.id === PANE)

  if (how === 'asked') {
    const { isPlaced } = await $.ui.open({ id: PANE, title: TITLE, focus: true })

    isClosedByHand = false
    watchFile($)
    void lookForNewer($)

    return isPlaced
  }

  if (isUp) {
    watchFile($)

    return true
  }

  if (how === 'always') {
    const { isPlaced } = await $.ui.open({ id: PANE, title: TITLE })

    watchFile($)

    return isPlaced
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

/** The chat's latest title as the session's transcript records it; '' for none. */
async function titleFromTranscript($: EngineInterface): Promise<string> {
  const { transcriptPath } = await $.session.info()

  if (transcriptPath === '' || !(await $.fs.exists(transcriptPath))) {
    return ''
  }

  const { size } = await $.fs.stat(transcriptPath)

  // The title is recorded again at every turn: the tail almost always holds it.
  for (const span of [262_144, 2_097_152]) {
    const offset = Math.max(0, size - span)
    const found = lastTitle(
      await $.fs.read(transcriptPath, { offset, length: size - offset }),
    )

    if (found !== '' || offset === 0) {
      return found
    }
  }

  return ''
}

/** Where an item is being captured: this chat, by its title, and this session. */
async function originOf($: EngineInterface): Promise<Origin> {
  const recorded = await titleFromTranscript($).catch(() => '')
  const session = await $.session.id().catch(() => '')

  return { chat: recorded || chatTitle, session }
}

/** Remembers in the store the project this session works on, for its next start. */
async function rememberProject(
  $: EngineInterface,
  project: string,
  origin?: Origin,
): Promise<void> {
  if (project === '' || project === remembered) {
    return
  }

  const where = origin ?? (await originOf($))
  const now = await $.clock.now()

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const held = await $.store.get(HOMES, { isVersioned: true })
    const { isSet } = await $.store.set(
      HOMES,
      withHome(homesFrom(held.value), where, project, now),
      { ifVersion: held.version },
    )

    if (isSet) {
      remembered = project

      return
    }
  }
}

/**
 * The project this session works on: the one Claude last touched here, the
 * one the store remembers for this session or its chat, the one the list
 * records for them, or the one the chat's title names; '' when none is known.
 */
async function sessionProjectOf($: EngineInterface, todos: readonly Todo[]): Promise<string> {
  const projects = projectsOf(todos)
  const isOnList = (key: string): boolean =>
    key !== '' && projects.some(one => one.slug === key)

  if (isOnList(current)) {
    return current
  }

  const origin = await originOf($)
  const homes = homesFrom(await $.store.get(HOMES).catch(() => undefined))
  const found = [
    origin.session === '' ? '' : (homes.sessions[origin.session]?.[0] ?? ''),
    origin.chat === '' ? '' : (homes.chats[origin.chat]?.[0] ?? ''),
    projectOfSession(todos, origin),
    projectInTitle(projects, origin.chat),
  ].find(isOnList)

  return found ?? ''
}

/**
 * Points the pane at this session's project, when one is known. Asked for by
 * the person it lets go of a project they picked; opened by itself it leaves
 * a picked project be.
 */
async function aimAtSession(
  $: EngineInterface,
  todos: readonly Todo[],
  isAsked: boolean,
): Promise<void> {
  if (!isAsked && (await read($, view)).isPinned) {
    return
  }

  const project = await sessionProjectOf($, todos)

  if (project !== '') {
    await update($, view, held => ({
      ...held,
      project,
      isPinned: false,
      expanded: held.project === project ? held.expanded : '',
    }))
  }
}

/** Opens an omnifocus: link without bringing OmniFocus to the front. */
async function openInOmniFocus($: EngineInterface, url: string): Promise<boolean> {
  try {
    const named = await $.process.run(['open', '-g', '-b', OMNIFOCUS_APP, url], {
      timeoutMs: 15_000,
    })

    if (named.exitCode === 0) {
      return true
    }

    const any = await $.process.run(['open', '-g', url], { timeoutMs: 15_000 })

    return any.exitCode === 0
  } catch {
    return false
  }
}

/**
 * Hands the next due to-do to OmniFocus, making its project in the folder
 * first where this mod has not made it yet. Answers how long to wait before
 * the next step, 0 when nothing is left to hand over.
 */
async function handOver($: EngineInterface): Promise<number> {
  if (!isMac) {
    return 0
  }

  const { todos, omnifocus } = await load($)

  if (!omnifocus.isOn) {
    return 0
  }

  const me = await $.session.id()
  const [todo] = todos
    .filter(one => isDue(one, omnifocus, isEveryDue) && (isEveryDue || one.session === me))
    .sort((a, b) => a.openedAt - b.openedAt || a.createdAt - b.createdAt)

  if (todo === undefined) {
    return 0
  }

  const project = omnifocusProject(todo)

  if (!isMade(omnifocus, project)) {
    if (!(await openInOmniFocus($, projectLink(omnifocus.folder, project)))) {
      $.ui.toast('OmniFocus ließ sich nicht erreichen. /todos omnifocus nachsenden versucht es noch einmal.')

      return 0
    }

    await change($, doc =>
      isMade(doc.omnifocus, project)
        ? doc
        : { ...doc, omnifocus: { ...doc.omnifocus, projects: [...doc.omnifocus.projects, project] } },
    )

    return SETTLE_MS
  }

  // Claimed in the file first, so a second pump never hands it over again.
  const now = await $.clock.now()
  const claimed = await change($, doc => ({
    ...doc,
    todos: doc.todos.map(one =>
      one.id === todo.id && one.sentAt === null ? { ...one, sentAt: now } : one,
    ),
  }))

  if (claimed.todos.find(one => one.id === todo.id)?.sentAt !== now) {
    return GAP_MS
  }

  if (!(await openInOmniFocus($, taskLink(todo, project)))) {
    await change($, doc => ({
      ...doc,
      todos: doc.todos.map(one =>
        one.id === todo.id && one.sentAt === now ? { ...one, sentAt: null } : one,
      ),
    }))
    $.ui.toast('OmniFocus ließ sich nicht erreichen. /todos omnifocus nachsenden versucht es noch einmal.')

    return 0
  }

  return GAP_MS
}

async function pumpStep($: EngineInterface): Promise<void> {
  let wait = 0

  try {
    wait = await handOver($)
  } catch (error) {
    $.ui.log(`OmniFocus: ${said(error)}`, { to: 'debug' })
  }

  if (wait > 0) {
    pumpSoon($, wait)
  } else {
    isEveryDue = false
  }
}

/** Starts the hand-over to OmniFocus, unless it runs already. */
function pumpSoon($: EngineInterface, ms: number): void {
  if (pump !== undefined) {
    return
  }

  pump = $.clock.after(ms, () => {
    pump = undefined
    void pumpStep($)
  })
}

/** The tool: adds, promotes, checks off, or reads; answers the text the model reads. */
async function serve(
  $: EngineInterface,
  input: Readonly<Record<string, unknown>>,
): Promise<string> {
  const refs = refsOf(input.done)
  const raises = refsOf(input.promote)
  const cwd = await $.session.cwd()
  const home = await homeOf($)
  const tasks = draftsOf(input.add).map(draft => ({
    ...draft,
    link: placed(draft.link, cwd, home),
  }))
  const thoughts = draftsOf(input.ideas).map(draft => ({
    ...draft,
    link: placed(draft.link, cwd, home),
  }))

  if (tasks.length + thoughts.length + refs.length + raises.length === 0) {
    const { todos } = await sync($)
    const asked = typeof input.project === 'string' ? input.project : ''
    const key = slug(asked)

    // A project Claude reads is the one this session works on.
    if (asked.trim() !== '' && projectsOf(todos).some(one => one.slug === key)) {
      current = key
      await update($, view, held => (held.isPinned ? held : { ...held, project: key }))
      await rememberProject($, key).catch(() => undefined)
    }

    return listing(todos, asked)
  }

  const now = await $.clock.now()
  const origin = await originOf($)
  let outcome: Outcome = {
    added: [],
    ideas: [],
    known: [],
    promoted: [],
    done: [],
    stale: [],
    missing: [],
  }

  const next = await change($, doc => {
    const more = add(doc.todos, tasks, now, 'claude', 'todo', origin)
    const roadmap = add(more.todos, thoughts, now, 'claude', 'idea', origin)
    const raised = promote(roadmap.todos, raises, now)
    const less = complete(raised.todos, refs, now, 'claude')

    outcome = {
      added: more.added,
      ideas: roadmap.added,
      known: [...more.known, ...roadmap.known],
      promoted: raised.promoted,
      done: less.done,
      stale: [...raised.stale, ...less.stale],
      missing: [...raised.missing, ...less.missing],
    }

    return { ...doc, todos: less.todos }
  })

  const [touched] = [
    ...outcome.added,
    ...outcome.ideas,
    ...outcome.promoted,
    ...outcome.known,
    ...outcome.done,
  ]

  if (touched !== undefined) {
    current = slug(touched.project)
    await update($, view, held =>
      held.isPinned ? held : { ...held, project: current },
    )
    await rememberProject($, current, origin).catch(() => undefined)
  }

  const line = notice(outcome)

  if (line !== '') {
    $.ui.toast(line)
  }

  if (outcome.added.length + outcome.ideas.length + outcome.promoted.length > 0 && opens !== 'never') {
    isClosedByHand = false
    void show($, opens === 'always' ? 'always' : 'capture').catch(() => undefined)
  }

  if (next.omnifocus.isOn && outcome.added.length + outcome.promoted.length > 0) {
    pumpSoon($, 50)
  }

  return report(outcome, next.todos)
}

/**
 * An item the person typed. `Project: title` goes to that project when it is
 * on the list; anything else to `into`, the project in view, the one Claude
 * last wrote to, or the loose pile.
 */
async function addByHand(
  $: EngineInterface,
  typed: string,
  into: string,
  kind: Todo['kind'],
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
  const origin = await originOf($)
  let made: Todo | undefined

  const next = await change($, doc => {
    const more = add(doc.todos, [draft], now, 'user', kind, origin)

    made = more.added[0] ?? more.known[0]

    return { ...doc, todos: more.todos }
  })

  await update($, view, (held): View => ({
    ...held,
    entry: held.entry + 1,
    tab: kind === 'idea' ? 'roadmap' : 'open',
  }))

  if (kind === 'todo' && next.omnifocus.isOn) {
    pumpSoon($, 50)
  }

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

  await change($, doc => ({ ...doc, todos: complete(doc.todos, [id], now, 'user').todos }))
}

async function revive($: EngineInterface, id: string): Promise<void> {
  const now = await $.clock.now()

  await change($, doc => ({ ...doc, todos: reopened(doc.todos, id, now) }))
}

async function mark($: EngineInterface, id: string): Promise<void> {
  let wanted: boolean | undefined

  await change($, doc => {
    wanted ??= !(doc.todos.find(todo => todo.id === id)?.isFlagged ?? false)

    return { ...doc, todos: flagged(doc.todos, id, wanted) }
  })
}

/** Turns an idea of the roadmap into a to-do marked as a milestone. */
async function promoteByHand($: EngineInterface, id: string): Promise<void> {
  const now = await $.clock.now()
  let raised: Todo | undefined

  const next = await change($, doc => {
    const result = promote(doc.todos, [id], now)

    raised = result.promoted[0]

    return { ...doc, todos: result.todos }
  })

  if (raised !== undefined) {
    $.ui.toast(`Milestone: ${raised.title}`)

    if (next.omnifocus.isOn) {
      pumpSoon($, 50)
    }
  }
}

async function switchOmniFocus($: EngineInterface, isOn: boolean): Promise<void> {
  const now = await $.clock.now()

  await change($, doc => ({
    ...doc,
    omnifocus: {
      ...doc.omnifocus,
      isOn,
      since: isOn && !doc.omnifocus.isOn ? now : doc.omnifocus.since,
    },
  }))
}

/**
 * Puts an item in the prompt box as a task for Claude. What the person has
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
 * Follows an item's link on the person's machine: a page in the browser, a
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
        todo => `  ${todo.isFlagged ? '⚑' : BOX} ${todo.title}${todo.isMilestone ? ' ◆ milestone' : ''}`,
      ),
    ])
  const ideas = ideasOf(todos, EVERY).length

  return [
    lines.length === 0 ? 'Keine offenen ToDos.' : lines.join('\n'),
    ...(ideas === 0 ? [] : [`Roadmap: ${ideas} ${ideas === 1 ? 'Idee' : 'Ideen'}`]),
  ].join('\n')
}

/** How things stand with OmniFocus, in one line. */
function omnifocusStatus({ todos, omnifocus }: Board): string {
  if (!isMac) {
    return 'OmniFocus gibt es nur auf dem Mac.'
  }

  if (!omnifocus.isOn) {
    return 'OmniFocus ist aus. /todos omnifocus an schickt neue ToDos von selbst dorthin.'
  }

  const sent = todos.filter(todo => todo.sentAt !== null && todo.doneAt === null).length
  const due = todos.filter(todo => isDue(todo, omnifocus, true)).length
  const where = omnifocus.folder === '' ? 'oben in der Projektliste' : `im Ordner „${omnifocus.folder}“`

  return `OmniFocus ist an: neue ToDos gehen ${where} in ein Projekt je Chat. ${sent} offene ToDos sind dort${due > 0 ? `, ${due} noch nicht (/todos omnifocus nachsenden)` : ''}.`
}

/** `/todos omnifocus [an|aus|nachsenden|ordner <Name>]`. */
async function omnifocusCommand($: EngineInterface, words: string): Promise<string> {
  const [verb = '', ...rest] = words.trim().split(/\s+/)
  const word = verb.toLowerCase()

  if (['an', 'ein', 'on'].includes(word)) {
    await switchOmniFocus($, true)
  } else if (['aus', 'off'].includes(word)) {
    await switchOmniFocus($, false)
  } else if (['ordner', 'folder'].includes(word)) {
    const name = rest.join(' ').trim()

    await change($, doc => ({
      ...doc,
      omnifocus: { ...doc.omnifocus, folder: name === '-' ? '' : name },
    }))
  } else if (['nachsenden', 'senden', 'send'].includes(word)) {
    const { todos, omnifocus } = await load($)

    if (!isMac || !omnifocus.isOn) {
      return omnifocusStatus(await load($))
    }

    const due = todos.filter(todo => isDue(todo, omnifocus, true)).length

    if (due === 0) {
      return 'Alle offenen ToDos sind schon in OmniFocus.'
    }

    isEveryDue = true
    pumpSoon($, 50)

    return `${due} ${due === 1 ? 'ToDo geht' : 'ToDos gehen'} jetzt nach OmniFocus.`
  } else if (word !== '') {
    return 'Das kenne ich nicht. Möglich: /todos omnifocus an, aus, nachsenden oder ordner <Name>.'
  }

  return omnifocusStatus(await load($))
}

export const register: Register = (on, options) => {
  folder = typeof options.data_dir === 'string' ? options.data_dir : ''
  opens = typeof options.auto_open === 'string' ? options.auto_open : 'always'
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
      description: 'ToDos und Roadmap zeigen, ein ToDo oder eine Idee anlegen, OmniFocus steuern',
      argumentHint: '[Projekt: Titel | idee Titel | omnifocus …]',
    })

    loaded = await versionOnDisk($).catch(() => '')
    isMac = await $.session
      .info()
      .then(info => info.platform === 'macos')
      .catch(() => false)

    try {
      // This copy is the folder's: a note an earlier copy left is out of date.
      await lookForNewer($)

      const { todos, omnifocus } = await sync($)

      // A pane that stayed up through a reload is watched again.
      if ((await $.ui.panes()).some(pane => pane.id === PANE)) {
        watchFile($)
      }

      // A session starts afresh after a restart, and after the desktop app
      // paused it to save memory: in `always` the pane is opened again.
      if (opens === 'always' && hasOpen(todos)) {
        void aimAtSession($, todos, false)
          .catch(() => undefined)
          .then(() => show($, 'always'))
          .catch(() => undefined)
      }

      // What this session captured before a reload, and has not handed over yet.
      if (omnifocus.isOn) {
        pumpSoon($, 3000)
      }
    } catch (error) {
      $.ui.log(`todos.json not read: ${said(error)}`, { to: 'debug' })
    }

    return next(e)
  })

  // The chat's title, which names its project in OmniFocus.
  on('classic.SessionStart', ($, e, next) => {
    const title = e.session_title?.trim() ?? ''

    if (title !== '') {
      chatTitle = title
    }

    return next(e)
  })

  on('classic.UserPromptSubmit', ($, e, next) => {
    const title = e.session_title?.trim() ?? ''

    if (title !== '') {
      chatTitle = title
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
    const [first = ''] = typed.split(/\s+/)
    const word = first.toLowerCase()
    const rest = typed.slice(first.length).trim()

    try {
      if (word === 'omnifocus') {
        return { text: await omnifocusCommand($, rest), isTextDisplayOnly: true }
      }

      const isIdea = (word === 'idee' || word === 'idea') && rest !== ''

      // The pane goes to this session's project, where an item typed without
      // one lands too.
      await aimAtSession($, (await load($)).todos, true).catch(() => undefined)

      const made =
        typed === '' ? undefined : await addByHand($, isIdea ? rest : typed, '', isIdea ? 'idea' : 'todo')
      const { todos } = await sync($)

      await update($, view, (held): View => ({
        ...held,
        tab: isIdea ? 'roadmap' : 'open',
        ...(made === undefined || slug(made.project) === held.project
          ? {}
          : { project: slug(made.project), isPinned: false, expanded: '' }),
      }))

      const isPlaced = await show($, 'asked')
      const head =
        made === undefined
          ? ''
          : `${made.kind === 'idea' ? 'Idee in der Roadmap' : 'Angelegt'} in ${made.project}: ${made.title}\n`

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

  if (opens === 'start' || opens === 'always') {
    // In `always` a surface that attaches finds the pane open, unless the person
    // closed it; in `start` the desktop app gets the widget.
    on('session.attach', async ($, e, next) => {
      const attached = await next(e)
      const isAlways = opens === 'always'

      if (isAlways ? !isClosedByHand : e.surface === 'desktop') {
        void sync($)
          .then(async ({ todos }) => {
            const isWanted = isAlways
              ? hasOpen(todos)
              : todos.some(todo => todo.doneAt === null)

            if (!isWanted) {
              return false
            }

            await aimAtSession($, todos, false).catch(() => undefined)

            return show($, isAlways ? 'always' : 'capture')
          })
          .catch(() => undefined)
      }

      return attached
    })
  }

  // A close by the person's own hand is theirs: `always` leaves the pane shut
  // until something new is captured or the session starts again.
  on('ui.close', ($, e, next) => {
    if (e.id === PANE && e.origin.kind === 'person') {
      isClosedByHand = true
    }

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Link, Select, Text } = $.ui.resolve(e)
    const { todos, omnifocus } = await read($, board)
    const shown = await read($, view)
    const projects = projectsOf(todos)
    const project = projects.find(one => one.slug === shown.project)
    const scope = project?.slug ?? EVERY
    const open = openOf(todos, scope)
    const ideas = ideasOf(todos, scope)
    const done = doneOf(todos, scope)
    const isAll = scope === EVERY
    const allOpen = openOf(todos, EVERY).length
    const allIdeas = ideasOf(todos, EVERY).length
    const allFlagged = todos.filter(todo => todo.doneAt === null && todo.isFlagged).length

    // The widget: what reads at a glance, since a click may not reach it.
    if (e.props.placement === 'widget') {
      const marked = open.filter(todo => todo.isFlagged).length

      return (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" gap="sm">
            <Text color="claude">✻</Text>
            <Text weight="semibold">
              {project === undefined ? TITLE : `${TITLE} · ${project.name}`}
            </Text>
          </Box>
          <Text dimColor size="footnote">
            {open.length} offen{marked > 0 ? ` · ${marked} markiert` : ''}
            {ideas.length > 0 ? ` · ${ideas.length} ${ideas.length === 1 ? 'Idee' : 'Ideen'}` : ''}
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

    const rule = '─'.repeat(Math.max(12, e.props.bodyColumns - 4))

    // A description longer than about two of the pane's lines gets a toggle.
    const twoLines = Math.max(40, (e.props.bodyColumns - 6) * 2)

    const tab = (name: View['tab'], label: string) =>
      shown.tab === name ? (
        <Text color="claude" weight="bold" underline>
          {label}
        </Text>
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

    // How much of a project is done, as a short bar in its own color.
    const bar = (one: Project) => {
      const total = one.open + one.done

      if (total === 0) {
        return null
      }

      const filled = Math.round((one.done / total) * 8)

      return (
        <Box flexDirection="row">
          <Text color="success">{'━'.repeat(filled)}</Text>
          <Text color="subtle">{'━'.repeat(8 - filled)}</Text>
        </Box>
      )
    }

    const head = (one: Project, count: number) => (
      <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
        <Text color={hueOf(one.name)}>●</Text>
        <Text weight="semibold">{`${one.name} · ${count}`}</Text>
        {bar(one)}
      </Box>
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

    // The line under a title: what kind of item it is, where it belongs, where
    // it went, each part apart.
    const meta = (todo: Todo, hasProject: boolean) => {
      const parts = [
        ...(todo.isMilestone
          ? [
              <Text color="planMode" size="caption">
                ◆ milestone
              </Text>,
            ]
          : []),
        ...(hasProject
          ? [
              <Text color={hueOf(todo.project)} size="caption">
                {todo.project}
              </Text>,
            ]
          : []),
        ...(todo.sentAt !== null
          ? [
              <Text dimColor size="caption">
                in OmniFocus
              </Text>,
            ]
          : []),
      ]

      return parts.length === 0 ? null : (
        <Box flexDirection="row" gap="xs" flexWrap="wrap">
          {parts.flatMap((part, at) =>
            at === 0
              ? [part]
              : [
                  <Text dimColor size="caption">
                    ·
                  </Text>,
                  part,
                ],
          )}
        </Box>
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
            {meta(todo, hasProject)}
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
              {todo.kind === 'idea' && (
                <Button
                  key={`task:${todo.id}`}
                  plain
                  dimColor
                  label="→ Task"
                  onPress={() => guarded($, promoteByHand($, todo.id))}
                />
              )}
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

    // A list of one kind: in one project its items; in every project what is
    // flagged leads, then each project's rest under its head.
    const listed = (items: readonly Todo[], kind: Todo['kind']) => {
      if (!isAll) {
        return (
          <Box flexDirection="column" gap="md">
            {project !== undefined && items.length > 0 && head(project, items.length)}
            {items.map(todo => row(todo, false))}
          </Box>
        )
      }

      const marked = items.filter(todo => todo.isFlagged)

      return (
        <Box flexDirection="column" gap="lg">
          {marked.length > 0 && (
            <Box flexDirection="column" gap="md">
              <Box flexDirection="row" gap="sm">
                <Text color="claude">⚑</Text>
                <Text weight="semibold">{`Markiert · ${marked.length}`}</Text>
              </Box>
              {marked.map(todo => row(todo, true))}
            </Box>
          )}
          {projects.map(one => {
            const rest = openOf(todos, one.slug, kind).filter(todo => !todo.isFlagged)

            return rest.length > 0 ? (
              <Box flexDirection="column" gap="md">
                {head(one, rest.length)}
                {rest.map(todo => row(todo, false))}
              </Box>
            ) : null
          })}
        </Box>
      )
    }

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
              ...(isAll ? [todo.project] : []),
              ...(todo.kind === 'idea' ? ['Idee'] : []),
              ...(todo.isMilestone ? ['milestone'] : []),
              ...(todo.doneBy === 'claude' ? ['von Claude abgehakt'] : []),
            ].join(' · ')}
          </Text>
        </Box>
      </Box>
    )

    const field = (kind: Todo['kind']) =>
      project !== undefined && (
        <Input
          key={`new:${shown.entry}`}
          placeholder={
            kind === 'idea' ? `Neue Idee in ${project.name}` : `Neues ToDo in ${project.name}`
          }
          submitLabel="anlegen"
          onSubmit={value => {
            void guarded($, addByHand($, value, project.name, kind))
          }}
        />
      )

    return (
      <Box flexDirection="column" gap="md" paddingX="sm">
        {shown.newer !== '' && (
          <Text color="warning" size="footnote">
            Neue Fassung {shown.newer} liegt bereit. /reload-plugins lädt sie in dieser Session.
          </Text>
        )}

        <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="sm">
          <Box flexDirection="row" gap="sm">
            <Text color="claude">✻</Text>
            <Text weight="bold">{TITLE}</Text>
          </Box>
          <Text dimColor size="footnote">
            {[
              `${allOpen} offen`,
              ...(allFlagged > 0 ? [`${allFlagged} markiert`] : []),
              `${allIdeas} ${allIdeas === 1 ? 'Idee' : 'Ideen'}`,
            ].join(' · ')}
          </Text>
        </Box>

        <Box flexDirection="column">
          <Box flexDirection="row" gap="md" alignItems="center" flexWrap="wrap">
            {tab('open', `Offen ${open.length}`)}
            {tab('roadmap', `Roadmap ${ideas.length}`)}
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
          <Text color="subtle" wrap="clip">
            {rule}
          </Text>
        </Box>

        {shown.tab === 'open' && (
          <Box flexDirection="column" gap="md">
            {open.length === 0 && (
              <Text dimColor size="footnote">
                {todos.length === 0
                  ? 'Noch keine ToDos. Claude trägt hier ein, was nach einer Antwort offen bleibt.'
                  : 'Nichts offen.'}
              </Text>
            )}
            {listed(open, 'todo')}
            {field('todo')}
          </Box>
        )}

        {shown.tab === 'roadmap' && (
          <Box flexDirection="column" gap="md">
            {ideas.length === 0 && (
              <Text dimColor size="footnote">
                Noch keine Ideen. Claude sammelt hier Vorschläge, die noch niemand beschlossen hat; → Task macht einen Milestone daraus.
              </Text>
            )}
            {listed(ideas, 'idea')}
            {field('idea')}
          </Box>
        )}

        {shown.tab === 'archive' && (
          <Box flexDirection="column" gap="md">
            <Text dimColor size="footnote">
              {done.length === 0
                ? 'Noch nichts erledigt.'
                : 'Erledigt, das Neueste zuerst. ↩ holt einen Eintrag zurück.'}
            </Text>
            {done.slice(0, ARCHIVE_ROWS).map(archived)}
            {done.length > ARCHIVE_ROWS && (
              <Text dimColor size="footnote">
                … und {done.length - ARCHIVE_ROWS} ältere
              </Text>
            )}
          </Box>
        )}

        {isMac && (
          <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
            <Text dimColor size="caption">
              {omnifocus.isOn
                ? `OmniFocus an · ${omnifocus.folder === '' ? 'ohne Ordner' : `Ordner ${omnifocus.folder}`}`
                : 'OmniFocus aus'}
            </Text>
            <Button
              key="omnifocus"
              plain
              dimColor
              label={omnifocus.isOn ? 'ausschalten' : 'einschalten'}
              onPress={() => guarded($, switchOmniFocus($, !omnifocus.isOn))}
            />
          </Box>
        )}
      </Box>
    )
  })
}
