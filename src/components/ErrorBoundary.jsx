import { Component } from 'react'

/** Si una pantalla falla, mostra un missatge en lloc d'una pàgina en blanc. */
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[BST] Error inesperat', error, info?.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="stage">
        <div className="config-missing" role="alert">
          <h1>Alguna cosa no ha anat bé</h1>
          <p>Hi ha hagut un error inesperat. Torna a carregar la pàgina; les teves dades estan desades.</p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Tornar a carregar</button>
        </div>
      </main>
    )
  }
}
