# Start a project and adopt starter changes

From the parent directory, clone the latest starter snapshot and run the initializer.

    git clone --depth=1 --no-tags --single-branch --branch main https://github.com/ak5/web-starter.git my-app
    node my-app/scripts/init.mjs --scope @myco --slug myapp

Use the pinned Node and pnpm versions and configure a Git author identity first.
Run setup before editing files or installing dependencies in the clone. The
initializer prepares the selected project separately and replaces the clone
after the first project commit succeeds. If setup fails, correct the reported
problem and retry with the original clone.

See the starter README for all options. In the new project, follow its README
to install dependencies, prepare local D1 and start the app. Add your own
repository as origin when ready. The project starts with one commit and its
starter source is recorded in the Starter-Repository and Starter-Revision
trailers.

## Adopt a starter change

Read the initial commit for the URL and baseline. In a disposable checkout,
fetch the selected starter commits with depth two to inspect each diff against
its parent. Use a project branch to port the relevant behavior and tests.
Update the project’s own migrations and lockfile where needed. Record each
adopted SHA in a Starter-Source trailer and describe partial adoption in the
commit body.

Example agent prompt:

> Read the initial commit’s starter URL and revision. Review upstream commit
> SHA and its prerequisites. Port the applicable behavior and tests while
> preserving the project's branding, data migrations, and enabled options.
> Show the project diff and test results.

To add mobile later, review the starter’s mobile workspace, patches, mise and
workflow entries, package scripts, and native setup docs together. Rebrand the
native app and test the platforms the project ships.
