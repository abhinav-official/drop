import React from 'react';
import { useHome } from './useHome';
import { HomeScreen } from './Home.screen';

export const Home: React.FC = () => {
  const props = useHome();
  return <HomeScreen {...props} />;
};