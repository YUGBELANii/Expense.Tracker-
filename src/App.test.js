import { render, screen } from '@testing-library/react';
import App from './App';

test('shows setup guidance when Supabase environment variables are missing', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: /supabase configuration missing/i })).toBeInTheDocument();
  expect(screen.getByText(/REACT_APP_SUPABASE_URL/)).toBeInTheDocument();
});
