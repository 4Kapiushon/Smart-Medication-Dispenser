// Loaded before every test file (see "test" in package.json). Unit tests must run on a fresh clone
// without backend/.env, so a throwaway JWT secret is provided when none is set.
import 'dotenv/config';

process.env.JWT_SECRET ||= 'unit-test-secret-that-is-at-least-32-characters-long';
