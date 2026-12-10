"""Execute every lesson's worked example and grading cases with CPython."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parents[1]
lessons = json.loads((root / "lessons.json").read_text())
notes = json.loads((root / "assets/lesson-rag.json").read_text())

def output(code, stdin):
    with TemporaryDirectory() as folder:
        run = subprocess.run(
            [sys.executable, "-I", "-c", code], input=stdin + "\n", text=True,
            capture_output=True, cwd=folder, check=True, timeout=5,
        )
    return run.stdout.removesuffix("\n")

assert set(notes) == {lesson["id"] for lesson in lessons}
for lesson in lessons:
    note = notes[lesson["id"]]
    assert [note["input"], note["output"]] == lesson["cases"][0]
    for stdin, expected in lesson["cases"]:
        actual = output(note["code"], stdin)
        assert actual == expected, (lesson["id"], stdin, expected, actual)
    print(lesson["id"], len(lesson["cases"]), "passed")
assert output("total = 0+1+2+3+4\nprint(total)", "5") == "10"
assert output("print(list(range(5)), sum(range(5)))", "") == "[0, 1, 2, 3, 4] 10"
assert output(lessons[0]["starter"], "5") == "10"

chapters = json.loads((root / "assets/chapter-rag.json").read_text())
covered = []
for chapter in chapters:
    examples = chapter["examples"]
    assert len(examples) >= 5
    assert len({example["code"] for example in examples}) == len(examples)
    for example in examples:
        actual = output(example["code"], example["input"])
        assert actual == example["output"], (chapter["id"], example["heading"], actual)
        if "quiz" in example:
            covered.append(example["quiz"])
        if "lesson" in example:
            key = example["lesson"]
            assert all(example[k] == v for k, v in notes[key].items())
            covered.append(key)
    print(chapter["title"], len(examples), "examples passed")
assert sorted(covered) == sorted(notes)
