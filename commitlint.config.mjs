// Commit messages follow Conventional Commits with a gitmoji code before the subject:
//   type(optional scope): :gitmoji: subject
//   e.g. "feat: :sparkles: stream the tests from Claude in the API route"
const GITMOJI_SUBJECT = /^:[a-z0-9_+-]+: \S/;

const config = {
  extends: ['@commitlint/config-conventional'],
  plugins: [
    {
      rules: {
        'subject-gitmoji': ({ subject }) => [
          subject === null || GITMOJI_SUBJECT.test(subject),
          'the subject must start with a gitmoji code and a space, e.g. ":sparkles: add the upload form"',
        ],
      },
    },
  ],
  rules: {
    'subject-gitmoji': [2, 'always'],
  },
  // The repo's first commit was created by GitHub (merge and revert messages are already ignored by default).
  ignores: [(message) => message.startsWith('Initial commit')],
};

export default config;
