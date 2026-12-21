import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

/**
 * Revamp tokens: warm paper light, graphite dark, one live orange-red
 * accent. Each token is a [light, dark] tuple; Astryx turns it
 * into light-dark() and mode="system" follows the OS setting.
 * The same values stand as --drop-* variables in Home.css for
 * the hand-written inline styles.
 */
export const dropTheme = defineTheme({
  name: 'drop',
  extends: neutralTheme,
  tokens: {
    '--color-background-body': ['#FAFAF7', '#101214'],
    '--color-background-surface': ['#FFFFFF', '#171A1E'],
    '--color-background-card': ['#FFFFFF', '#171A1E'],
    '--color-background-popover': ['#FFFFFF', '#1E2227'],
    '--color-text-primary': ['#14161A', '#F2F0EA'],
    '--color-text-secondary': ['#6B7078', '#9AA0A8'],
    '--color-border': ['#E6E3DB', '#262B31'],
    '--color-border-emphasized': ['#E6E3DB', '#262B31'],
    '--color-accent': ['#E03E00', '#FF6A3D'],
    '--color-on-accent': ['#FFFFFF', '#06231B'],
    '--color-text-accent': ['#E03E00', '#FF6A3D'],
    '--color-icon-accent': ['#E03E00', '#FF6A3D'],
  },
});
