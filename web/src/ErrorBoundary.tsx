import { Component, type ErrorInfo, type ReactNode } from 'react';

/** Se uma tela quebrar, mostra um aviso com saída em vez de deixar a janela em branco. */
export class ErrorBoundary extends Component<{ children: ReactNode; label?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro na tela:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="grid min-h-64 place-items-center p-6 text-center">
        <div className="max-w-sm">
          <p className="text-lg font-semibold text-white">Algo quebrou{this.props.label ? ` em ${this.props.label}` : ''}</p>
          <p className="mt-2 text-sm text-zinc-400">Seus dados estão salvos. Recarregue a tela para continuar.</p>
          <div className="mt-5 flex justify-center gap-2">
            <button type="button" onClick={() => this.setState({ error: null })} className="h-10 rounded-full border border-line bg-card px-5 text-sm text-zinc-200 hover:bg-card-hover">
              Tentar de novo
            </button>
            <button type="button" onClick={() => window.location.reload()} className="h-10 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-5 text-sm font-medium text-white">
              Recarregar
            </button>
          </div>
        </div>
      </div>
    );
  }
}
