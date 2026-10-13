import "./globals.css";
import "@/app/ui/main.css";
import Header from "./Header";
import { ToastProvider } from "./Toast";

export default function RootLayout({ children }) {
  return (
    <html lang="ru">
        <head>
            <title>Файлообменник</title>
            <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        </head>
      <body>
          <ToastProvider>
              <Header />
              {children}
              <footer className={"footer"}>
                  <p className={"footer-text"}>© 2025 свэн-тим</p>
              </footer>
          </ToastProvider>
      </body>
    </html>
  );
}
