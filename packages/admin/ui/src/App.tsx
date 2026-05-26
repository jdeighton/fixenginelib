import React from 'react';
import SessionList from './components/SessionList.js';

export default function App() {
  return (
    <div style={{ fontFamily: 'monospace', padding: '1rem' }}>
      <h1 style={{ fontSize: '1.25rem', marginBottom: '1rem' }}>FIX Engine Admin</h1>
      <SessionList />
    </div>
  );
}
