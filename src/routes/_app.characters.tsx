import { createFileRoute } from '@tanstack/react-router';
import { CharactersPage } from '@/features/characters';

export const Route = createFileRoute('/_app/characters')({
  component: CharactersPage,
});
