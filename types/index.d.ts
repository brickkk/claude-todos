/** One item as todos.json keeps it: a to-do, or an idea on the roadmap. */
export type Todo = {
  id: string
  /** `todo` on the list, `idea` on the roadmap. */
  kind: 'todo' | 'idea'
  /** The project's name as first written; projects are told apart by its slug. */
  project: string
  title: string
  description: string
  /** An absolute path, an http(s) URL, or '' for none. */
  link: string
  isFlagged: boolean
  /** A to-do that came from the roadmap. */
  isMilestone: boolean
  /** The title of the Claude chat it was captured in; '' when unknown. */
  chat: string
  /** The id of the session it was captured in; '' when unknown. */
  session: string
  createdAt: number
  /** When it last became open: its creation, its reactivation or its promotion. */
  openedAt: number
  /** When it was checked off; null while open. */
  doneAt: number | null
  doneBy: 'user' | 'claude' | null
  addedBy: 'user' | 'claude'
  /** When it was handed to OmniFocus; null while it was not. */
  sentAt: number | null
}

/** How to-dos go to OmniFocus, kept beside them so every session reads it. */
export type OmniFocus = {
  isOn: boolean
  /** The OmniFocus folder the projects go in; '' for the top of the list. */
  folder: string
  /** To-dos that opened before this go only when sent on purpose. */
  since: number
  /** The OmniFocus projects this mod has made, by name. */
  projects: string[]
}

/** The file's content. */
export type Doc = { todos: Todo[]; omnifocus: OmniFocus }

/** The file's content as the session last read it; `rev` is the file's mtime. */
export type Board = Doc & { rev: number }

/** What the pane shows. */
export type View = {
  tab: 'open' | 'roadmap' | 'archive'
  /** The slug of the project shown, or '*' for every project. */
  project: string
  /** The person picked the project: Claude's captures no longer move it. */
  isPinned: boolean
  /** The id of the item whose description is shown whole; '' for none. */
  expanded: string
  /** Counts the items typed into the pane, so its field empties after each. */
  entry: number
  /**
   * The version the mod's folder holds while it is not the one this session
   * loaded; '' while the session is up to date.
   */
  newer: string
}

declare module 'claude-code' {
  interface PluginState {
    'project-todos': { board: Shaped<Board>; view: Shaped<View> }
  }
}
