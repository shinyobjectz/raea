// The form kit's contexts, apart from kit.tsx so the fields in their own files (TagField, MarkField) can read them
// without importing the kit that registers them.
import { createFormHookContexts } from "@tanstack/react-form"

export const { fieldContext, formContext, useFieldContext, useFormContext } = createFormHookContexts()
