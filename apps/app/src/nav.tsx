import { createContext, useContext } from "react"

/** Opening an item from anywhere: a card, an item embedded in a read document. */
export const Nav = createContext<{ open: (id: string) => void }>({ open: () => {} })
export const useNav = () => useContext(Nav)
