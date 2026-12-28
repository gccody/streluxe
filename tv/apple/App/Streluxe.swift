import SwiftUI
import Security

private enum Keychain {
    static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.gccody.streluxe.tv",
        kSecAttrAccount as String: "session"
    ]

    static func load() -> Credentials? {
        var item: CFTypeRef?
        var lookup = query
        lookup[kSecReturnData as String] = true
        guard SecItemCopyMatching(lookup as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(Credentials.self, from: data)
    }

    static func save(_ credentials: Credentials) throws {
        var item = query
        item[kSecValueData as String] = try JSONEncoder().encode(credentials)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        try clear()
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else {
            throw SiteError("Couldn’t save this session on Apple TV.")
        }
    }

    static func clear() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw SiteError("Couldn’t remove this session from Apple TV.")
        }
    }
}

@main
struct StreluxeTV: App {
    var body: some Scene {
        WindowGroup {
            RootView().preferredColorScheme(.dark)
        }
    }
}

private struct RootView: View {
    @State private var saved = Keychain.load()
    @State private var site = ""
    @State private var key = ""
    @State private var account: Account?
    @State private var profiles: [ViewerProfile] = []
    @State private var profile: String?
    @State private var busy = false
    @State private var error: String?
    @State private var attempt = 0

    var body: some View {
        Group {
            if let account, let saved, profile == nil {
                VStack(spacing: 30) {
                    Text("Who’s watching?").font(.largeTitle)
                    ForEach(profiles) { person in
                        Button(person.name) { profile = person.id }
                    }
                    Button("Sign out") { Task { await leave(Client(saved), account) } }
                }
            } else if let account, let saved, let profile {
                let client = Client(saved, profile: profile)
                TabView {
                    Browse(client: client, account: account, searching: false)
                        .tabItem { Label("Home", systemImage: "house") }
                    Browse(client: client, account: account, searching: true)
                        .tabItem { Label("Search", systemImage: "magnifyingglass") }
                    VStack(spacing: 30) {
                        Text(account.name).font(.title)
                        Text(saved.origin).foregroundStyle(.secondary)
                        if account.kids != nil {
                            Text("Parental controls are on. Only approved titles can play on this TV.")
                        }
                        if let error { Text(error) }
                        if profiles.count > 1 { Button("Switch profile") { self.profile = nil } }
                        Button("Sign out") { Task { await leave(client, account) } }.disabled(busy)
                    }.tabItem { Label("Account", systemImage: "person.crop.circle") }
                }
            } else {
                VStack(spacing: 30) {
                    Text("STRELUXE").font(.largeTitle.bold()).tracking(6).foregroundStyle(.red)
                    if saved == nil {
                        TextField("https://your-site.example", text: $site)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        SecureField("Sign-in key", text: $key)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                    if let error { Text(error).multilineTextAlignment(.center) }
                    if busy { ProgressView("Signing in…") }
                    else {
                        Button(saved == nil ? "Sign in" : "Try again") { attempt += 1 }
                            .disabled(saved == nil && (site.isEmpty || key.isEmpty))
                        if saved != nil { Button("Forget this session") { forget() } }
                    }
                }
                .frame(width: 850)
            }
        }
        .task(id: attempt) {
            if account != nil || (saved == nil && (attempt == 0 || key.isEmpty)) { return }
            busy = true
            defer { busy = false }
            error = nil
            do {
                let client: Client
                if let saved { client = Client(saved) }
                else { client = try await Client.login(site: site, key: key) }
                key = ""
                let me = try await client.me()
                profiles = try await client.history(me).profiles
                profile = profiles.count == 1 ? profiles.first?.id : nil
                if saved == nil { try Keychain.save(client.credentials) }
                saved = client.credentials
                account = me
            } catch {
                if !Task.isCancelled { self.error = error.localizedDescription }
            }
        }
    }

    private func leave(_ client: Client, _ account: Account) async {
        busy = true
        defer { busy = false }
        do {
            try await client.logout(account)
            forget()
        } catch {
            forget()
            if saved == nil { self.error = "Signed out locally. The site couldn’t confirm sign-out." }
        }
    }

    private func forget() {
        do {
            try Keychain.clear()
            site = saved?.origin ?? site
            saved = nil
            account = nil
            profile = nil
            profiles = []
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}
