import Capacitor
import CryptoKit
import UIKit
import WebKit

@objc(LocalServerPlugin)
final class LocalServerPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "LocalServerPlugin"
    let jsName = "LocalServer"
    let pluginMethods: [CAPPluginMethod] = []

    private lazy var certificateSha256 = getConfig().getString("certificateSha256")
    private lazy var downloads = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)

    override func handleWKWebViewURLAuthenticationChallenge(
        _ challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) -> Bool {
        guard let credential = pinnedCredential(for: challenge) else { return false }
        completionHandler(.useCredential, credential)
        return true
    }

    override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard navigationAction.shouldPerformDownload,
              let url = navigationAction.request.url,
              isServer(host: url.host, port: url.port) else { return nil }
        download(url)
        return true
    }

    private func isServer(host: String?, port: Int?) -> Bool {
        guard let server = bridge?.config.serverURL else { return false }
        return host == server.host && port == server.port
    }

    private func pinnedCredential(for challenge: URLAuthenticationChallenge) -> URLCredential? {
        let space = challenge.protectionSpace
        guard isServer(host: space.host, port: space.port),
              let trust = space.serverTrust,
              let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate],
              let certificate = chain.first else { return nil }
        let digest = SHA256.hash(data: SecCertificateCopyData(certificate) as Data)
        let fingerprint = digest.map { String(format: "%02x", $0) }.joined()
        return fingerprint == certificateSha256 ? URLCredential(trust: trust) : nil
    }

    private func download(_ url: URL) {
        bridge?.webView?.configuration.websiteDataStore.httpCookieStore.getAllCookies { [weak self] cookies in
            guard let self else { return }
            let serverCookies = cookies.filter { $0.domain == url.host }
            var request = URLRequest(url: url)
            request.allHTTPHeaderFields = HTTPCookie.requestHeaderFields(with: serverCookies)
            self.downloads.downloadTask(with: request) { location, response, _ in
                let file = Self.keepDownload(at: location, response: response)
                DispatchQueue.main.async { self.finishDownload(file) }
            }.resume()
        }
    }

    private static func keepDownload(at location: URL?, response: URLResponse?) -> URL? {
        guard let location, let response = response as? HTTPURLResponse, response.statusCode == 200 else { return nil }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let file = folder.appendingPathComponent(response.suggestedFilename ?? response.url?.lastPathComponent ?? "archivo")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try FileManager.default.moveItem(at: location, to: file)
            return file
        } catch {
            return nil
        }
    }

    private func finishDownload(_ file: URL?) {
        guard let controller = bridge?.viewController else { return }
        guard let file else {
            let alert = UIAlertController(title: nil, message: "No se pudo descargar el archivo.", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cerrar", style: .default))
            controller.present(alert, animated: true)
            return
        }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = controller.view
        share.popoverPresentationController?.sourceRect = CGRect(x: controller.view.bounds.midX, y: controller.view.bounds.midY, width: 0, height: 0)
        controller.present(share, animated: true)
    }
}

extension LocalServerPlugin: URLSessionDelegate {
    func urlSession(
        _ session: URLSession,
        didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        guard let credential = pinnedCredential(for: challenge) else {
            completionHandler(.performDefaultHandling, nil)
            return
        }
        completionHandler(.useCredential, credential)
    }
}
