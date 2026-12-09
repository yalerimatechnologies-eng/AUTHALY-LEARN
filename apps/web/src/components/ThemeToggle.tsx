import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { applyTheme, currentTheme, type Theme } from '../services/theme';
import { GlassToggle } from './GlassToggle';

export const ThemeToggle: React.FC = () => {
  const [theme, setTheme] = useState<Theme>(currentTheme());
  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    window.addEventListener('authaly-theme', sync);
    return () => window.removeEventListener('authaly-theme', sync);
  }, []);
  const dark = theme === 'dark';
  return (
    <>
    <GlassToggle />
    <button type="button" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} aria-pressed={dark} onClick={() => applyTheme(dark ? 'light' : 'dark')} className="flex h-9 w-9 items-center justify-center rounded-full text-[#0055FF]">
      {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
    </>
  );
};

export default ThemeToggle;
