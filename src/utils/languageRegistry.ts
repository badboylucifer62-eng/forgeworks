export type ExecutionMode =
  | 'html-preview'
  | 'js-sandbox'
  | 'ts-sandbox'
  | 'python-pyodide'
  | 'sql-sandbox'
  | 'ai-simulate';

export interface LanguageSpec {
  id: string;
  label: string;
  extension: string;
  defaultFilename: string;
  executionMode: ExecutionMode;
  commentPrefix: string;
  keywords: string[];
  builtins: string[];
  starterCode: string;
}

export const IDE_LANGUAGES: LanguageSpec[] = [
  {
    id: 'python',
    label: 'Python',
    extension: 'py',
    defaultFilename: 'main.py',
    executionMode: 'python-pyodide',
    commentPrefix: '#',
    keywords: [
      'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not',
      'and', 'or', 'import', 'from', 'as', 'try', 'except', 'finally', 'raise',
      'with', 'yield', 'lambda', 'pass', 'break', 'continue', 'async', 'await',
      'True', 'False', 'None',
    ],
    builtins: ['print', 'len', 'range', 'enumerate', 'zip', 'map', 'filter', 'sum', 'min', 'max', 'sorted', 'dict', 'list', 'set', 'tuple', 'str', 'int', 'float', 'isinstance'],
    starterCode: `def summarize_scores(scores: list[int]) -> dict[str, float]:
    if not scores:
        raise ValueError("scores list cannot be empty")
    return {
        "count": len(scores),
        "average": round(sum(scores) / len(scores), 2),
        "highest": max(scores),
    }


if __name__ == "__main__":
    sample = [88, 94, 79, 97, 85]
    print("Report:", summarize_scores(sample))
`,
  },
  {
    id: 'html',
    label: 'HTML5',
    extension: 'html',
    defaultFilename: 'index.html',
    executionMode: 'html-preview',
    commentPrefix: '<!--',
    keywords: ['<!DOCTYPE', 'html', 'head', 'body', 'main', 'section', 'header', 'footer', 'nav', 'article', 'div', 'span', 'button', 'form', 'input', 'script', 'style'],
    builtins: ['class', 'id', 'href', 'src', 'type', 'aria-label', 'data-'],
    starterCode: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HTML5 Page</title>
</head>
<body>
  <main style="font-family: system-ui; max-width: 680px; margin: 40px auto; padding: 0 20px;">
    <h1>Interactive HTML5 Workspace</h1>
    <p>Edit markup, CSS, or JavaScript and inspect the live preview.</p>
  </main>
</body>
</html>
`,
  },
  {
    id: 'css',
    label: 'CSS3',
    extension: 'css',
    defaultFilename: 'styles.css',
    executionMode: 'html-preview',
    commentPrefix: '/*',
    keywords: ['@media', '@keyframes', '@import', ':root', ':hover', ':focus-visible', 'from', 'to'],
    builtins: ['display', 'grid-template-columns', 'flex-direction', 'gap', 'padding', 'margin', 'color', 'background', 'border-radius', 'transition'],
    starterCode: `:root {
  --surface: #ffffff;
  --ink: #0f172a;
  --accent: #2563eb;
}

body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: var(--surface);
  color: var(--ink);
}
`,
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    extension: 'js',
    defaultFilename: 'app.js',
    executionMode: 'js-sandbox',
    commentPrefix: '//',
    keywords: [
      'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while',
      'switch', 'case', 'break', 'continue', 'try', 'catch', 'finally', 'throw',
      'async', 'await', 'class', 'extends', 'new', 'import', 'export', 'default',
      'true', 'false', 'null', 'undefined',
    ],
    builtins: ['console.log', 'Array.isArray', 'Object.keys', 'Object.entries', 'JSON.stringify', 'JSON.parse', 'Promise.all', 'Math.max', 'fetch', 'Map', 'Set'],
    starterCode: `function calculateDiscount(price, percent) {
  if (price < 0 || percent < 0 || percent > 100) {
    throw new RangeError('Invalid price or discount percentage');
  }
  return Number((price * (1 - percent / 100)).toFixed(2));
}

console.log('Discounted total:', calculateDiscount(120, 15));
`,
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    extension: 'ts',
    defaultFilename: 'index.ts',
    executionMode: 'ts-sandbox',
    commentPrefix: '//',
    keywords: [
      'const', 'let', 'function', 'return', 'interface', 'type', 'enum', 'implements',
      'extends', 'class', 'public', 'private', 'readonly', 'as', 'if', 'else',
      'for', 'while', 'async', 'await', 'try', 'catch', 'throw', 'import', 'export',
      'string', 'number', 'boolean', 'unknown', 'never', 'void',
    ],
    builtins: ['console.log', 'Record', 'Partial', 'Pick', 'Omit', 'Promise', 'Map', 'Set', 'JSON.stringify'],
    starterCode: `interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
}

function countPending(tasks: TaskItem[]): number {
  return tasks.filter((t) => !t.completed).length;
}

const sampleTasks: TaskItem[] = [
  { id: '1', title: 'Write unit tests', completed: true },
  { id: '2', title: 'Ship release', completed: false },
];

console.log('Pending tasks:', countPending(sampleTasks));
`,
  },
  {
    id: 'react',
    label: 'React (TSX)',
    extension: 'tsx',
    defaultFilename: 'Component.tsx',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['import', 'export', 'default', 'function', 'return', 'const', 'interface', 'type', 'if', 'else', 'useState', 'useEffect', 'useMemo'],
    builtins: ['React.FC', 'useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'className', 'onClick', 'onChange'],
    starterCode: `import React, { useState } from 'react';

export function CounterCard({ initial = 0 }: { initial?: number }) {
  const [count, setCount] = useState(initial);

  return (
    <div className="p-4 rounded-lg border border-slate-200">
      <p className="text-sm font-medium">Count: {count}</p>
      <button type="button" onClick={() => setCount((c) => c + 1)}>
        Increment
      </button>
    </div>
  );
}
`,
  },
  {
    id: 'nextjs',
    label: 'Next.js',
    extension: 'tsx',
    defaultFilename: 'app/page.tsx',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['export', 'default', 'async', 'function', 'return', 'import', 'const', 'await', 'interface', 'type'],
    builtins: ['NextResponse.json', 'NextRequest', 'Metadata', 'Link', 'Image', 'cookies', 'headers'],
    starterCode: `import React from 'react';

export default async function HomePage() {
  return (
    <main className="max-w-4xl mx-auto p-8">
      <h1 className="text-2xl font-bold">Next.js App Router Page</h1>
      <p className="mt-2 text-slate-600">Server-rendered entry page.</p>
    </main>
  );
}
`,
  },
  {
    id: 'nodejs',
    label: 'Node.js',
    extension: 'mjs',
    defaultFilename: 'server.mjs',
    executionMode: 'js-sandbox',
    commentPrefix: '//',
    keywords: ['import', 'export', 'const', 'let', 'async', 'await', 'function', 'return', 'try', 'catch', 'throw'],
    builtins: ['process.env', 'Buffer.from', 'URL', 'crypto.randomUUID', 'console.log'],
    starterCode: `// Node.js ES Module service utility
export function buildHealthPayload(serviceName) {
  return {
    service: serviceName,
    status: 'ok',
    timestamp: new Date().toISOString(),
  };
}

console.log(JSON.stringify(buildHealthPayload('api-gateway'), null, 2));
`,
  },
  {
    id: 'java',
    label: 'Java',
    extension: 'java',
    defaultFilename: 'Main.java',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['public', 'private', 'protected', 'class', 'interface', 'extends', 'implements', 'static', 'final', 'void', 'return', 'if', 'else', 'for', 'while', 'try', 'catch', 'new', 'import', 'package'],
    builtins: ['System.out.println', 'String', 'List', 'ArrayList', 'Map', 'HashMap', 'Optional', 'Objects.requireNonNull'],
    starterCode: `import java.util.List;

public class Main {
    public static int sumEven(List<Integer> values) {
        return values.stream().filter(v -> v % 2 == 0).mapToInt(Integer::intValue).sum();
    }

    public static void main(String[] args) {
        System.out.println("Even sum: " + sumEven(List.of(1, 2, 3, 4, 6)));
    }
}
`,
  },
  {
    id: 'c',
    label: 'C',
    extension: 'c',
    defaultFilename: 'main.c',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['#include', '#define', 'int', 'char', 'float', 'double', 'void', 'struct', 'typedef', 'enum', 'const', 'static', 'return', 'if', 'else', 'for', 'while', 'sizeof'],
    builtins: ['printf', 'snprintf', 'malloc', 'calloc', 'free', 'strlen', 'memcpy', 'NULL'],
    starterCode: `#include <stdio.h>

int factorial(int n) {
    int result = 1;
    for (int i = 2; i <= n; i++) {
        result *= i;
    }
    return result;
}

int main(void) {
    printf("5! = %d\\n", factorial(5));
    return 0;
}
`,
  },
  {
    id: 'cpp',
    label: 'C++',
    extension: 'cpp',
    defaultFilename: 'main.cpp',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['#include', 'using', 'namespace', 'class', 'struct', 'template', 'typename', 'auto', 'const', 'constexpr', 'virtual', 'override', 'public', 'private', 'return', 'if', 'else', 'for', 'while'],
    builtins: ['std::cout', 'std::vector', 'std::string', 'std::unordered_map', 'std::unique_ptr', 'std::sort'],
    starterCode: `#include <iostream>
#include <numeric>
#include <vector>

int main() {
    std::vector<int> nums{3, 7, 11, 15};
    int total = std::accumulate(nums.begin(), nums.end(), 0);
    std::cout << "Total: " << total << std::endl;
    return 0;
}
`,
  },
  {
    id: 'csharp',
    label: 'C#',
    extension: 'cs',
    defaultFilename: 'Program.cs',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['using', 'namespace', 'public', 'private', 'internal', 'class', 'record', 'interface', 'static', 'async', 'await', 'var', 'return', 'if', 'else', 'foreach', 'try', 'catch'],
    builtins: ['Console.WriteLine', 'Task', 'List', 'Dictionary', 'Enumerable', 'ArgumentNullException'],
    starterCode: `using System;
using System.Linq;

public class Program
{
    public static void Main()
    {
        int[] values = { 4, 8, 15, 16, 23, 42 };
        Console.WriteLine($"Average: {values.Average():F2}");
    }
}
`,
  },
  {
    id: 'php',
    label: 'PHP',
    extension: 'php',
    defaultFilename: 'index.php',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['<?php', 'declare', 'namespace', 'use', 'class', 'function', 'public', 'private', 'return', 'if', 'elseif', 'else', 'foreach', 'try', 'catch', 'throw', 'echo'],
    builtins: ['array_map', 'array_filter', 'json_encode', 'htmlspecialchars', 'strlen', 'count'],
    starterCode: `<?php
declare(strict_types=1);

function greetUser(string $name): string {
    $safe = trim($name) ?: 'Developer';
    return "Hello, {$safe}!";
}

echo greetUser("Ada") . PHP_EOL;
`,
  },
  {
    id: 'ruby',
    label: 'Ruby',
    extension: 'rb',
    defaultFilename: 'app.rb',
    executionMode: 'ai-simulate',
    commentPrefix: '#',
    keywords: ['def', 'end', 'class', 'module', 'if', 'elsif', 'else', 'unless', 'do', 'while', 'return', 'yield', 'begin', 'rescue', 'ensure', 'require'],
    builtins: ['puts', 'p', 'each', 'map', 'select', 'reduce', 'nil?', 'empty?'],
    starterCode: `def word_frequencies(text)
  text.downcase.scan(/[a-z0-9]+/).tally
end

puts word_frequencies("Ruby code is clean and ruby is expressive").inspect
`,
  },
  {
    id: 'go',
    label: 'Go',
    extension: 'go',
    defaultFilename: 'main.go',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['package', 'import', 'func', 'type', 'struct', 'interface', 'var', 'const', 'return', 'if', 'else', 'for', 'range', 'switch', 'case', 'defer', 'go', 'chan', 'select'],
    builtins: ['fmt.Println', 'fmt.Printf', 'make', 'len', 'cap', 'append', 'errors.New', 'context.Background'],
    starterCode: `package main

import "fmt"

func filterPositive(nums []int) []int {
	out := make([]int, 0, len(nums))
	for _, n := range nums {
		if n > 0 {
			out = append(out, n)
		}
	}
	return out
}

func main() {
	fmt.Println("Positive:", filterPositive([]int{-2, 4, 0, 9, -1}))
}
`,
  },
  {
    id: 'rust',
    label: 'Rust',
    extension: 'rs',
    defaultFilename: 'main.rs',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['fn', 'let', 'mut', 'const', 'struct', 'enum', 'impl', 'trait', 'pub', 'mod', 'use', 'match', 'if', 'else', 'for', 'in', 'while', 'loop', 'return', 'async', 'await'],
    builtins: ['println!', 'Vec', 'Option', 'Result', 'Some', 'None', 'Ok', 'Err', 'String::from'],
    starterCode: `fn average(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let sum: f64 = values.iter().sum();
    Some(sum / values.len() as f64)
}

fn main() {
    let data = [10.0, 20.0, 30.0];
    println!("Average: {:?}", average(&data));
}
`,
  },
  {
    id: 'kotlin',
    label: 'Kotlin',
    extension: 'kt',
    defaultFilename: 'Main.kt',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['package', 'import', 'fun', 'val', 'var', 'class', 'data', 'sealed', 'object', 'interface', 'return', 'if', 'else', 'when', 'for', 'in', 'try', 'catch', 'suspend'],
    builtins: ['println', 'listOf', 'mutableListOf', 'mapOf', 'require', 'checkNotNull'],
    starterCode: `data class Metric(val name: String, val value: Double)

fun main() {
    val metrics = listOf(Metric("latency_ms", 18.4), Metric("uptime_pct", 99.98))
    metrics.forEach { println("\${it.name}: \${it.value}") }
}
`,
  },
  {
    id: 'swift',
    label: 'Swift',
    extension: 'swift',
    defaultFilename: 'main.swift',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['import', 'func', 'let', 'var', 'struct', 'class', 'enum', 'protocol', 'extension', 'return', 'if', 'else', 'guard', 'switch', 'case', 'for', 'in', 'async', 'await', 'throws'],
    builtins: ['print', 'Array', 'Dictionary', 'Result', 'Optional'],
    starterCode: `struct OrderLine {
    let name: String
    let price: Double
    let qty: Int
}

let cart = [OrderLine(name: "Notebook", price: 14.5, qty: 2)]
let total = cart.reduce(0.0) { $0 + $1.price * Double($1.qty) }
print("Total:", total)
`,
  },
  {
    id: 'dart',
    label: 'Dart',
    extension: 'dart',
    defaultFilename: 'main.dart',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['import', 'void', 'final', 'const', 'var', 'class', 'extends', 'implements', 'return', 'if', 'else', 'for', 'in', 'async', 'await', 'Future', 'Stream'],
    builtins: ['print', 'List', 'Map', 'Set', 'DateTime.now'],
    starterCode: `Future<void> main() async {
  final items = <String>['Auth', 'Sync', 'Offline Cache'];
  for (final item in items) {
    print('Module ready: $item');
  }
}
`,
  },
  {
    id: 'flutter',
    label: 'Flutter',
    extension: 'dart',
    defaultFilename: 'lib/main.dart',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['import', 'class', 'extends', 'final', 'const', 'override', 'Widget', 'BuildContext', 'State', 'StatefulWidget', 'StatelessWidget', 'return'],
    builtins: ['runApp', 'MaterialApp', 'Scaffold', 'AppBar', 'Center', 'Column', 'ElevatedButton', 'setState'],
    starterCode: `import 'package:flutter/material.dart';

void main() => runApp(const MaterialApp(home: CounterScreen()));

class CounterScreen extends StatefulWidget {
  const CounterScreen({super.key});
  @override
  State<CounterScreen> createState() => _CounterScreenState();
}

class _CounterScreenState extends State<CounterScreen> {
  int _count = 0;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Flutter Counter')),
      body: Center(child: Text('Count: $_count')),
      floatingActionButton: FloatingActionButton(
        onPressed: () => setState(() => _count++),
        child: const Icon(Icons.add),
      ),
    );
  }
}
`,
  },
  {
    id: 'react_native',
    label: 'React Native',
    extension: 'tsx',
    defaultFilename: 'App.tsx',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['import', 'export', 'default', 'function', 'return', 'const', 'useState', 'useEffect'],
    builtins: ['SafeAreaView', 'View', 'Text', 'Pressable', 'StyleSheet.create', 'FlatList'],
    starterCode: `import React, { useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text } from 'react-native';

export default function App() {
  const [taps, setTaps] = useState(0);

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>Taps: {taps}</Text>
      <Pressable style={styles.button} onPress={() => setTaps((t) => t + 1)}>
        <Text style={styles.buttonText}>Tap Here</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '600', marginBottom: 12 },
  button: { backgroundColor: '#2563eb', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  buttonText: { color: '#ffffff', fontWeight: '600' },
});
`,
  },
  {
    id: 'sql',
    label: 'SQL',
    extension: 'sql',
    defaultFilename: 'queries.sql',
    executionMode: 'sql-sandbox',
    commentPrefix: '--',
    keywords: [
      'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET',
      'DELETE', 'CREATE', 'TABLE', 'PRIMARY', 'KEY', 'NOT', 'NULL', 'ORDER',
      'BY', 'ASC', 'DESC', 'LIMIT', 'GROUP', 'JOIN', 'LEFT', 'INNER', 'ON', 'AND', 'OR',
    ],
    builtins: ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE'],
    starterCode: `CREATE TABLE orders (id INT, customer TEXT, total INT, status TEXT);
INSERT INTO orders VALUES (1, 'Alice', 140, 'paid');
INSERT INTO orders VALUES (2, 'Bob', 85, 'pending');
INSERT INTO orders VALUES (3, 'Clara', 230, 'paid');

SELECT customer, total, status FROM orders WHERE status = 'paid' ORDER BY total DESC;
`,
  },
  {
    id: 'r',
    label: 'R',
    extension: 'r',
    defaultFilename: 'analysis.r',
    executionMode: 'ai-simulate',
    commentPrefix: '#',
    keywords: ['function', 'if', 'else', 'for', 'in', 'while', 'return', 'TRUE', 'FALSE', 'NULL', 'NA', 'library'],
    builtins: ['c', 'data.frame', 'mean', 'median', 'sd', 'summary', 'print', 'paste0'],
    starterCode: `scores <- c(82, 91, 76, 88, 95)
cat("Mean score:", mean(scores), "\\n")
cat("Std dev:", round(sd(scores), 2), "\\n")
`,
  },
  {
    id: 'matlab',
    label: 'MATLAB',
    extension: 'm',
    defaultFilename: 'signal_analysis.m',
    executionMode: 'ai-simulate',
    commentPrefix: '%',
    keywords: ['function', 'end', 'if', 'elseif', 'else', 'for', 'while', 'switch', 'case', 'return', 'disp', 'fprintf'],
    builtins: ['linspace', 'sin', 'cos', 'mean', 'std', 'zeros', 'ones', 'plot', 'size'],
    starterCode: `t = linspace(0, 1, 5);
signal = sin(2 * pi * t);
fprintf('Peak amplitude: %.3f\\n', max(signal));
`,
  },
  {
    id: 'bash',
    label: 'Shell / Bash',
    extension: 'sh',
    defaultFilename: 'deploy.sh',
    executionMode: 'ai-simulate',
    commentPrefix: '#',
    keywords: ['#!/usr/bin/env', 'set', 'if', 'then', 'elif', 'else', 'fi', 'for', 'do', 'done', 'while', 'case', 'esac', 'function', 'local', 'export', 'exit'],
    builtins: ['echo', 'printf', 'mkdir', 'cp', 'mv', 'grep', 'awk', 'sed', 'curl', 'jq'],
    starterCode: `#!/usr/bin/env bash
set -euo pipefail

APP_ENV="\${1:-production}"
echo "Running pre-flight check for environment: \${APP_ENV}"
`,
  },
  {
    id: 'solidity',
    label: 'Solidity',
    extension: 'sol',
    defaultFilename: 'Vault.sol',
    executionMode: 'ai-simulate',
    commentPrefix: '//',
    keywords: ['pragma', 'solidity', 'contract', 'interface', 'library', 'struct', 'enum', 'event', 'modifier', 'function', 'returns', 'public', 'external', 'internal', 'private', 'view', 'pure', 'payable', 'require', 'emit', 'mapping', 'address', 'uint256', 'bool'],
    builtins: ['msg.sender', 'msg.value', 'block.timestamp', 'keccak256'],
    starterCode: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract CounterVault {
    uint256 public count;
    address public immutable owner;

    event Incremented(address indexed caller, uint256 newCount);

    constructor() {
        owner = msg.sender;
    }

    function increment() external {
        count += 1;
        emit Incremented(msg.sender, count);
    }
}
`,
  },
  {
    id: 'lua',
    label: 'Lua',
    extension: 'lua',
    defaultFilename: 'script.lua',
    executionMode: 'ai-simulate',
    commentPrefix: '--',
    keywords: ['local', 'function', 'end', 'return', 'if', 'then', 'elseif', 'else', 'for', 'in', 'do', 'while', 'repeat', 'until', 'and', 'or', 'not', 'true', 'false', 'nil'],
    builtins: ['print', 'ipairs', 'pairs', 'table.insert', 'string.format', 'math.floor'],
    starterCode: `local function clamp(val, min_v, max_v)
  return math.max(min_v, math.min(max_v, val))
end

print("Clamped value:", clamp(142, 0, 100))
`,
  },
  {
    id: 'assembly',
    label: 'Assembly',
    extension: 'asm',
    defaultFilename: 'sum.asm',
    executionMode: 'ai-simulate',
    commentPrefix: ';',
    keywords: ['section', 'global', 'mov', 'add', 'sub', 'mul', 'cmp', 'jmp', 'je', 'jne', 'jg', 'jl', 'call', 'ret', 'push', 'pop', 'syscall', 'db', 'dw', 'dd', 'dq'],
    builtins: ['rax', 'rbx', 'rcx', 'rdx', 'rsi', 'rdi', 'rsp', 'rbp', 'eax', 'ebx'],
    starterCode: `; x86-64 NASM integer sum example
section .text
    global add_pair

add_pair:
    mov rax, rdi
    add rax, rsi
    ret
`,
  },
];

export function getLanguageSpecById(id: string): LanguageSpec {
  return (
    IDE_LANGUAGES.find((l) => l.id === id) ||
    IDE_LANGUAGES.find((l) => l.id === 'javascript')!
  );
}

export function detectLanguageSpec(filename: string, storedLanguage?: string): LanguageSpec {
  const lowerPath = filename.toLowerCase();
  const ext = lowerPath.split('.').pop() || '';
  if (lowerPath.endsWith('app.tsx') && lowerPath.includes('native')) {
    return getLanguageSpecById('react_native');
  }
  if (lowerPath.includes('app/page.tsx') || lowerPath.includes('next.config')) {
    return getLanguageSpecById('nextjs');
  }
  if (lowerPath.includes('lib/main.dart')) {
    return getLanguageSpecById('flutter');
  }

  const extMatch: Record<string, string> = {
    py: 'python',
    html: 'html',
    htm: 'html',
    css: 'css',
    js: 'javascript',
    cjs: 'javascript',
    mjs: 'nodejs',
    ts: 'typescript',
    tsx: 'react',
    jsx: 'react',
    java: 'java',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    hpp: 'cpp',
    cs: 'csharp',
    php: 'php',
    rb: 'ruby',
    go: 'go',
    rs: 'rust',
    kt: 'kotlin',
    kts: 'kotlin',
    swift: 'swift',
    dart: 'dart',
    sql: 'sql',
    r: 'r',
    m: 'matlab',
    sh: 'bash',
    bash: 'bash',
    zsh: 'bash',
    sol: 'solidity',
    lua: 'lua',
    asm: 'assembly',
    s: 'assembly',
  };

  if (extMatch[ext]) {
    return getLanguageSpecById(extMatch[ext]);
  }
  if (storedLanguage) {
    const byStored = IDE_LANGUAGES.find(
      (l) => l.id === storedLanguage.toLowerCase() || l.label.toLowerCase() === storedLanguage.toLowerCase()
    );
    if (byStored) return byStored;
  }
  return getLanguageSpecById('javascript');
}
