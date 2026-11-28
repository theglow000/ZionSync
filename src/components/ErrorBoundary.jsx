import React from "react";
import ErrorScreen from "./ErrorScreen";

/**
 * Catches a crash in one tab or page so the rest of the app keeps working,
 * and shows the friendly ErrorScreen instead of a blank page.
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo);
  }

  handleTryAgain = () => this.setState({ error: null });

  render() {
    if (this.state.error)
      return (
        <ErrorScreen
          error={this.state.error}
          onTryAgain={this.handleTryAgain}
        />
      );
    return this.props.children;
  }
}

export default ErrorBoundary;
