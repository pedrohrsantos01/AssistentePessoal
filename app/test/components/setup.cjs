// Worklets 0.13 / Gesture Handler 3 (SDK 58): the UI runtime does not exist in Jest; the official mock stands in for it.
jest.mock('react-native-worklets',()=>require('react-native-worklets/src/mock'));
require('react-native-reanimated').setUpTests();
