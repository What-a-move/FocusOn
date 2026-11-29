import Foundation

struct ProgressSnapshot: Codable {
    struct Today: Codable {
        let totalActiveMs: Int
        let dailyTargetMs: Int
        let achieved: Bool?
    }

    struct Week: Codable {
        let totalActiveMs: Int
        let weeklyTargetMs: Int?
    }

    struct Streak: Codable {
        let currentDays: Int
        let longestDays: Int
    }

    static let fileName = "focus-progress.json"
    static let kind = "FocusOn.Progress"

    let date: String
    let today: Today
    let week: Week
    let streak: Streak?

    static func localDay(_ date: Date) -> String {
        let calendar = Calendar(identifier: .gregorian)
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
}
