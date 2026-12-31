// The Mac's own translation (Translation framework), which can only be called from Swift.
// Called by src/mac_translation.rs, which describes what goes in and out.

import Foundation
import Translation

typealias Done = @convention(c) (UnsafeMutableRawPointer, UnsafePointer<CChar>?) -> Void

/// The pointer is only handed back, never looked at.
private struct Context: @unchecked Sendable {
    let pointer: UnsafeMutableRawPointer
}

@_cdecl("mac_translate")
func macTranslate(_ input: UnsafePointer<CChar>, _ context: UnsafeMutableRawPointer, _ done: @escaping Done) {
    let json = Data(String(cString: input).utf8)
    let context = Context(pointer: context)
    Task.detached {
        var answer: String?
        do {
            let sentences = try JSONDecoder().decode([String].self, from: json)
            if #available(macOS 26.0, *), let translations = try await translate(sentences) {
                answer = String(decoding: try JSONEncoder().encode(translations), as: UTF8.self)
            }
        } catch {
            NSLog("The Mac's translation failed: %@", String(describing: error))
        }
        if let answer {
            answer.withCString { done(context.pointer, $0) }
        } else {
            done(context.pointer, nil)
        }
    }
}

/// `nil` when the languages are not on this Mac. They are never downloaded from here.
@available(macOS 26.0, *)
private func translate(_ sentences: [String]) async throws -> [String]? {
    let english = Locale.Language(identifier: "en")
    let japanese = Locale.Language(identifier: "ja")
    let availability: LanguageAvailability
    let session: TranslationSession
    if #available(macOS 26.4, *) {
        // What it does by itself now, said so that it stays that way.
        availability = LanguageAvailability(preferredStrategy: .highFidelity)
        session = TranslationSession(installedSource: english, target: japanese, preferredStrategy: .highFidelity)
    } else {
        availability = LanguageAvailability()
        session = TranslationSession(installedSource: english, target: japanese)
    }
    guard await availability.status(from: english, to: japanese) == .installed else { return nil }
    var translations: [String] = []
    for sentence in sentences {
        do {
            translations.append(try await session.translate(sentence).targetText)
        } catch TranslationError.nothingToTranslate {
            // Only signs or digits.
            translations.append(sentence)
        }
    }
    return translations
}
