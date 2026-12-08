import { render, screen } from '@testing-library/react-native';

import { jobDetailCopy } from './copy';
import { JobDetailScreen } from './index';

describe('JobDetailScreen', () => {
  it('shows the job for a valid id', async () => {
    const id = '019af3c2-7b1e-7c4a-9d2f-3e5a6b7c8d9e';

    await render(<JobDetailScreen id={id} />);

    expect(screen.getByText(jobDetailCopy.title(id))).toBeOnTheScreen();
  });

  it('shows an invalid-link message when the id is not a UUID', async () => {
    await render(<JobDetailScreen id="not-a-job" />);

    expect(screen.getByText(jobDetailCopy.invalidId)).toBeOnTheScreen();
  });

  it('shows an invalid-link message when the id param is repeated', async () => {
    await render(<JobDetailScreen id={['a', 'b']} />);

    expect(screen.getByText(jobDetailCopy.invalidId)).toBeOnTheScreen();
  });
});
