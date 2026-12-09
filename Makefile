# hesperian-mobile library Makefile
#
# Apps include util/hesperian-makefile, not this file.

# Version part to bump for a release: patch, minor or major
BUMP ?= patch

.PHONY: help
help:
	@echo "make test\t\t run the unit tests"
	@echo "make release\t\t release a new patch version: bump, tag vX.Y.Z and push"
	@echo "make release BUMP=minor\t same for a minor (or major) version"

.PHONY: test
test:
	npm test

# npm version commits the bumped package.json/package-lock.json and creates the
# vX.Y.Z tag; pushing the tag runs .github/workflows/release.yaml, which creates
# the GitHub release and moves the vX.Y.X tag that apps depend on.
.PHONY: release
release: _release-check test
	npm version $(BUMP)
	git push --follow-tags
	@echo "Released v$$(node -p 'require("./package.json").version')."
	@echo "Release workflow: https://github.com/Hesperian/hesperian-mobile/actions"
	@if [ "$(BUMP)" != patch ]; then \
		echo "Apps depend on vX.Y.X: update their package.json to the new minor/major tag."; \
	fi

.PHONY: _release-check
_release-check:
	@case "$(BUMP)" in patch|minor|major) ;; \
		*) echo "release: BUMP must be patch, minor or major"; exit 1;; esac
	@test "$$(git rev-parse --abbrev-ref HEAD)" = master || \
		{ echo "release: must be on master"; exit 1; }
	@test -z "$$(git status --porcelain --untracked-files=no)" || \
		{ echo "release: commit or stash changes first"; exit 1; }
	@git fetch -q origin
	@test -z "$$(git rev-list HEAD..origin/master)" || \
		{ echo "release: master is behind origin/master; pull first"; exit 1; }
