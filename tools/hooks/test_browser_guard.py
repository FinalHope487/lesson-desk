import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[2]


class BrowserGuardTest(unittest.TestCase):
    def run_hook(self, agent, name, tool_input):
        config_path = ".codex/hooks.json" if agent == "codex" else ".claude/settings.json"
        config = json.loads((ROOT / config_path).read_text(encoding="utf-8"))
        matching = [
            group for group in config["hooks"]["PreToolUse"]
            if re.search(group["matcher"], name)
        ]
        if not matching:
            return ""
        self.assertEqual(len(matching), 1)
        [hook] = matching[0]["hooks"]
        result = subprocess.run(
            shlex.split(hook["command"]),
            cwd=ROOT,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
            input=json.dumps({
                "hook_event_name": "PreToolUse",
                "cwd": str(ROOT),
                "tool_name": name,
                "tool_input": tool_input,
            }).encode(),
            capture_output=True,
            check=True,
            timeout=hook["timeout"],
        )
        self.assertEqual(result.stderr, b"")
        return result.stdout.decode()

    def test_direct_file_navigation_is_denied(self):
        cases = [
            ("codex", "mcp__cua_repl__js", {"code": 'await tab.goto("file:///D:/index.html")'}),
            ("codex", "mcp__cua_repl__js", {"code": 'await tab.goto("file:/D:/index.html")'}),
            ("claude", "mcp__plugin_playwright_playwright__browser_navigate", {"url": "FILE:///tmp/index.html"}),
            ("codex", "mcp__chrome-devtools__new_page", {"options": {"url": "file:///tmp/index.html"}}),
            ("codex", "Bash", {"command": "chrome file:///tmp/index.html"}),
            ("codex", "PowerShell", {"command": "Start-Process 'file:///D:/index.html'"}),
        ]
        for agent, name, tool_input in cases:
            with self.subTest(agent=agent, name=name, tool_input=tool_input):
                output = self.run_hook(agent, name, tool_input)
                self.assertTrue(output, "hook 未回傳拒絕訊息")
                decision = json.loads(output)["hookSpecificOutput"]
                self.assertEqual(decision["permissionDecision"], "deny")
                reason = decision["permissionDecisionReason"]
                self.assertIn("HTTP(S)", reason)
                self.assertIn("專案文件指定的瀏覽器稽核指令", reason)
                self.assertNotIn("audit-course-browser.js", reason)

    def test_other_calls_are_allowed(self):
        cases = [
            ("codex", "mcp__cua_repl__js", {"code": 'await tab.goto("http://127.0.0.1:8765")'}),
            ("claude", "mcp__chrome-devtools__navigate_page", {"url": "https://example.com/"}),
            ("codex", "Bash", {"command": "node audit-course-browser.js --local --batch-evidence"}),
            ("codex", "Bash", {"command": "rg 'file://' audit-course-browser.js"}),
            ("codex", "Bash", {"command": "rg 'Start-Process file://' docs"}),
            ("codex", "Bash", {"command": "chrome https://example.com; rg 'file://' docs"}),
            ("claude", "Read", {"file_path": "docs/project-rules.md"}),
        ]
        for agent, name, tool_input in cases:
            with self.subTest(agent=agent, name=name, tool_input=tool_input):
                self.assertEqual(self.run_hook(agent, name, tool_input), "")


if __name__ == "__main__":
    unittest.main()
