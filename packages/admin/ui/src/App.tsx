import React, { useState } from 'react';
import SessionList from './components/SessionList.js';
import MessageViewer from './components/MessageViewer.js';

export default function App() {
  const [selectedSession, setSelectedSession] = useState<string | null>(null);

  return (
    <div style={{ fontFamily: 'monospace', padding: '1rem' }}>
      <h1 style={{ fontSize: '1.25rem', marginBottom: '1rem' }}>FIX Engine Admin</h1>
      <SessionList onSelect={setSelectedSession} selectedId={selectedSession} />
      {selectedSession && (
        <MessageViewer key={selectedSession} sessionId={selectedSession} />
      )}
    </div>
  );
}
