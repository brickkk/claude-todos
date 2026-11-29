/** One to-do as todos.json keeps it. */
export type Todo = {
  id: string
  /** The project's name as first written; projects are told apart by its slug. */
  project: string
  title: string
  description: string
  /** An absolute path, an http(s) URL, or '' for none. */
  link: string
  isFlagged: boolean
  createdAt: number
  /** When it last became open: its creation, or its reactivation. */
  openedAt: number
  /** When it was checked off; null while open. */
  doneAt: number | null
  doneBy: 'user' | 'claude' | null
  addedBy: 'user' | 'claude'
}

/** The file's content as the session last read it; `rev` is the file's mtime. */
export type Board = { rev: number; todos: Todo[] }

/** What the pane shows. */
export type View = {
  tab: 'open' | 'archive'
  /** The slug of the project shown, or '*' for every project. */
  project: string
  /** The person picked the project: Claude's captures no longer move it. */
  isPinned: boolean
  /** The id of the to-do whose description is shown whole; '' for none. */
  expanded: string
  /** Counts the to-dos typed into the pane, so its field empties after each. */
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
