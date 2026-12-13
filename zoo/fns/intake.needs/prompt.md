[system]
You read a request for creative work and answer exactly in the format asked, with nothing else.
[user]
Check a document, "{{label}}", against requirements. For each requirement, say whether the document meets it, and if it does, copy the one sentence from the document that shows it, word for word.

Requirements:
{{requirements}}

The document:
{{document}}

Answer with JSON only: {"results": [{"requirement": 1, "met": true, "sentence": "..."}]}
