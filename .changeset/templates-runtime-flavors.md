---
"sv": minor
---

refactor(sv): restructure project templates around a shared `base` with runtime template flavors

Templates (`minimal`, `demo`, `library`, `playground`) are now defined with
`defineTemplate` and applied at runtime through the same machinery as add-ons:
shared skeleton content lives in `templates/base`, flavors declare their
dependencies and `run` logic in `templates/*.ts`, and the playground template
writes its downloaded files through the `sv` API instead of manual file/AST
manipulation.
