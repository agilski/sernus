import { render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';

import { BottomSheet } from './bottom-sheet';

// The apps have no Node types, so Jest's own fs and path, typed here.
declare const __dirname: string;
const fs = jest.requireActual<{ readdirSync(path: string, options: { recursive: true }): string[]; readFileSync(path: string, encoding: 'utf8'): string }>('fs');
const { join } = jest.requireActual<{ join(...parts: string[]): string }>('path');

describe('BottomSheet', () => {
  it('hosts its React Native content in an RNHostView, so taps inside the sheet reach it on Android', async () => {
    await render(
      <BottomSheet isPresented onDismiss={() => {}}>
        <Text>Inside</Text>
      </BottomSheet>,
    );
    expect(within(screen.getByTestId('rn-host-view')).getByText('Inside')).toBeOnTheScreen();
  });

  it('shows nothing while closed', async () => {
    await render(
      <BottomSheet isPresented={false} onDismiss={() => {}}>
        <Text>Inside</Text>
      </BottomSheet>,
    );
    expect(screen.queryByText('Inside')).toBeNull();
  });

  it('is the only way the app opens @expo/ui’s BottomSheet', () => {
    const src = join(__dirname, '..');
    const direct = fs
      .readdirSync(src, { recursive: true })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith('bottom-sheet.tsx'))
      .filter((file) => /import \{[^}]*\bBottomSheet\b[^}]*\} from '@expo\/ui'/.test(fs.readFileSync(join(src, file), 'utf8')));
    expect(direct).toEqual([]);
  });
});
