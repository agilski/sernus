// jest-expo's test environment, keeping Node's own fetch: Expo replaces the global fetch with
// expo/fetch, which has no native side in Jest, and MSW (@sernus/api-mocks) answers requests made
// through Node's fetch. src/utils/jest-setup.ts puts it back.
const { TestEnvironment } = require('jest-expo/src/preset/nativeEnvironment');

class SernusTestEnvironment extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    this.global.__nodeFetch = this.global.fetch;
  }
}

module.exports = SernusTestEnvironment;
module.exports.TestEnvironment = SernusTestEnvironment;
