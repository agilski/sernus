// On Android (edge to edge) the keyboard covers the bottom of the screen and nothing makes room for it,
// so fields under it can't be scrolled to. Screens with text fields scroll with react-native-keyboard-
// controller instead, which needs its KeyboardProvider at the root. Jest has no keyboard, so this checks
// the wiring; the behaviour itself is checked on a phone.

// The apps have no Node types, so Jest's own fs and path, typed here.
declare const __dirname: string;
const fs = jest.requireActual<{ readdirSync(path: string, options: { recursive: true }): string[]; readFileSync(path: string, encoding: 'utf8'): string }>('fs');
const { join } = jest.requireActual<{ join(...parts: string[]): string }>('path');

const src = join(__dirname, '..');
const read = (file: string) => fs.readFileSync(join(src, file), 'utf8');
const files = fs.readdirSync(src, { recursive: true }).filter((file) => /\.tsx$/.test(file) && !/\.test\.tsx$/.test(file));

const fromReactNative = (code: string, name: string) => new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from 'react-native';`).test(code);
const hasFields = (code: string) => /<(TextInput|TextField|CodeInput)\b|keyboardShouldPersistTaps/.test(code);

describe('screens with text fields and the keyboard', () => {
  it('scroll with KeyboardAwareScrollView, not React Native’s ScrollView', () => {
    const plain = files.filter((file) => {
      const code = read(file);
      return hasFields(code) && fromReactNative(code, 'ScrollView') && /<ScrollView\b/.test(code);
    });
    expect(plain).toEqual([]);
  });

  it('make room with the keyboard controller’s KeyboardAvoidingView, on Android too', () => {
    expect(files.filter((file) => fromReactNative(read(file), 'KeyboardAvoidingView'))).toEqual([]);
  });

  it('have the KeyboardProvider at the root', () => {
    expect(read('components/app-providers.tsx')).toMatch(/<KeyboardProvider\b/);
  });
});
