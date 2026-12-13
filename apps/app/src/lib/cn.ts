import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

/** Joins class names; a later utility wins over an earlier one of the same kind (text colour, background, ...). */
export function cn(...parts: ClassValue[]): string {
  return twMerge(clsx(parts))
}
