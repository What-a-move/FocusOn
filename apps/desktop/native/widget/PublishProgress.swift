import Foundation
import WidgetKit

@main
enum PublishProgress {
    static func main() throws {
        guard CommandLine.arguments.count == 2,
              let group = CommandLine.arguments.last,
              group.range(of: #"^[A-Z0-9]{10}\.com\.focuson\.desktop$"#, options: .regularExpression) != nil,
              let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw CocoaError(.fileWriteNoPermission)
        }

        let url = container.appendingPathComponent(ProgressSnapshot.fileName)
        let data = FileHandle.standardInput.readDataToEndOfFile()
        if data.isEmpty {
            do { try FileManager.default.removeItem(at: url) }
            catch CocoaError.fileNoSuchFile { }
        } else {
            let snapshot = try JSONDecoder().decode(ProgressSnapshot.self, from: data)
            try JSONEncoder().encode(snapshot).write(to: url, options: .atomic)
        }
        WidgetCenter.shared.reloadTimelines(ofKind: ProgressSnapshot.kind)
    }
}
