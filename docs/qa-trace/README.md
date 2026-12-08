# QA traces

One file per feature: the evidence of how its tests were designed and proven.
Written for every feature built with the [AI QA workflow](https://github.com/peterolah-qa/qavant-qa-workflow); the template and the CI gate that requires it come with W3.

Each trace records:

1. **Requirement** and its IDs
2. **AI proposal**: the scenarios the AI suggested, with layer and reasoning ([prompt](https://github.com/peterolah-qa/qavant-qa-workflow/blob/v1/prompts/test-design.md))
3. **Human decision**: what was kept, moved to another layer or rejected, and why
4. **Tests**: file and title for each kept scenario
5. **Seen failure**: the mutant or injected fault that made each test fail for the right reason
6. **Lessons**: Do/Don't pairs this feature added to `.ai/lessons.md`
