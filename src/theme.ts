import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

export const dropTheme = defineTheme({
  name: 'drop',
  extends: neutralTheme,
  tokens: {
    '--color-background-body': '#FAFAF8',
    '--color-background-surface': '#FAFAF8',
    '--color-background-card': '#FAFAF8',
    '--color-text-primary': '#141414',
    '--color-text-secondary': '#6F6F6F',
    '--color-border': '#E6E4DF',
    '--color-border-emphasized': '#E6E4DF',
    '--color-accent': '#E03E00',
    '--color-on-accent': '#FFFFFF',
    '--color-text-accent': '#E03E00',
    '--color-icon-accent': '#E03E00',
  },
});