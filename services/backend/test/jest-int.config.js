/** Integration tests: real NestJS app + real PostgreSQL (TEST_DATABASE_URL). */
module.exports = {
  rootDir: '..',
  testRegex: 'test/integration/.*\.int-spec\.ts$',
  transform: { '^.+\.ts$': ['ts-jest', { isolatedModules: true }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
  testEnvironment: 'node',
  globalSetup: '<rootDir>/test/integration/global-setup.ts',
  testTimeout: 30000,
};
